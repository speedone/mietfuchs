// Anlage V: Jede Position wird genau einmal vergeben (`distribute` in ownedWindow.ts), von Hand gerechnet (#1467, #1487 bis #1490).
//
// Beispiele, wenn nichts anderes steht: 1.200 € im Jahr 2025, Wohnungen je 50 m². „Unentgeltlich“ heißt: ortsübliche Miete so hoch und das
// Entgelt 0 €, dass die Quote praktisch 0 ist. Januar bis Juni sind 181 Tage, Juli bis Dezember 184.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReport, taxReportFor } from '../src/calc.ts'
import { snapshotOf, type Snapshot, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { paysNothing } from '../testing/taxShares.ts'
import { branchCase } from '../testing/kernelStocks.ts'
import { makeRng } from '../../shared/testing/random.ts'

const YEAR = 2025
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const tenancy = (unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id: unitId.toLowerCase(), unitId, tenantName: unitId.toLowerCase(), persons: 1, personHistory: [], start: '2010-01-01', end: null, prepayments: [], prepaymentOverrides: {},
  baseRents: [{ from: '2010-01', monthlyCents: 0 }], directCharges: paysNothing(YEAR), ...over,
})
const cost = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({ id: 'p', period: calendarPeriod(YEAR), category: 'Müllbeseitigung', description: 'p', amountCents: 120000, key: 'area', ...over })
type Stands = [string, string | null, ...[string, number][]]
const house = (units: SnapshotUnit[], tenancies: SnapshotTenancy[], item: SnapshotCostItem, meters: Stands[] = []): SnapshotSource => ({
  units, tenancies, costItems: [item], payments: [], closedSettlements: [],
  // Ein gewählter Bezugszähler und ein Zwischenzähler messen einen Teil des Hauses (`common`), wie sie die Oberfläche anbietet; sonst ist ein Zähler ohne Wohnung der Hauptzähler.
  meters: meters.map(([id, unitId]) => ({ id, unitId, type: 'kaltwasser', name: id, ...(id === item.meterRest?.referenceMeterId || item.meterRest?.subMeters.some((x) => x.meterId === id) ? { scope: 'common' as const } : {}) })),
  readings: meters.flatMap(([id, , ...values]) => values.map(([date, value]) => ({ id: id + date, meterId: id, date, value }))),
})
const WATER: Partial<SnapshotCostItem> = { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser' }
const SHOP = { kind: 'gewerbe' as const }
const from = (date: string, usage: 'eigen' | 'vermietet' | 'ausgenommen', before: 'eigen' | 'vermietet' | 'ausgenommen' = 'vermietet'): Partial<SnapshotUnit> => ({ selfPersons: 1, usageChanges: [{ from: '2000-01-01', usage: before }, { from: date, usage }] })
const OWN: Partial<SnapshotUnit> = { participates: false, selfUsed: true, selfPersons: 1 }
const BOUGHT: Partial<Snapshot> = { ownership: { from: '2025-07-01' } }

// Privat, unentgeltlich und abziehbar in Cent. `cheap`: die unentgeltlich vermieteten Wohnungen.
function split(s: SnapshotSource, cheap: readonly string[], more: Partial<Snapshot> = {}): [number, number, number] {
  const units = s.units.map((u) => (cheap.includes(u.id) ? { ...u, localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] } : u))
  const item = taxReport({ ...snapshotOf({ ...s, units }, YEAR), ...more }).expenses.items.find((x) => x.costItemId === 'p') ?? assert.fail('Position fehlt')
  return [item.privateCents, item.gratuitousCents ?? 0, item.deductibleCents]
}
// Die Abrechnung bucht volle Cent; auf einen Teil des Jahres hochgerechnet weicht der Anteil bis zu zwei Cent ab.
const near = (got: readonly number[], want: readonly number[], what = ''): void => assert.ok(got.length === want.length && got.every((x, i) => Math.abs(x - (want[i] ?? 0)) <= 2), `${what}: ${got} statt ${want}`)

test('Mietverhältnis endet am Tag des Kaufs, danach Eigennutzung: Der alte Mieter bekommt nichts aus der Besitzzeit', () => {
  // Kauf 01.07., A bis 30.09. selbst, ab 01.10. neu vermietet: je 92 von 184 Tagen, A die Hälfte: 300 € privat, 300 € unentgeltlich.
  const units = [unit('A', { selfPersons: 1, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }, { from: '2025-10-01', usage: 'vermietet' }] }), unit('B')]
  const a2 = tenancy('A', { id: 'a2', tenantName: 'a2', start: '2025-10-01' })
  for (const end of ['2025-06-30', '2025-07-01', '2025-07-15']) for (const key of ['area', 'units', 'persons'] as const) {
    near(split(house(units, [tenancy('A', { end }), a2, tenancy('B')], cost({ key })), ['A'], BOUGHT), [30000, 30000, 60000], `${key}, Ende ${end}`)
  }
})

test('Einzelbeträge: Der Betrag zählt auch bei Pauschale und Inklusivmiete für eine Wohnung, die das ganze Jahr außerhalb ist', () => {
  for (const over of [{}, { costModel: 'flatRate' as const }, { costModel: 'inclusive' as const }]) {
    near(split(house([unit('A', { participates: false }), unit('B')], [tenancy('A', over), tenancy('B')], cost({ key: 'amounts', tenancyAmounts: { a: 60000, b: 60000 } })), ['A']), [0, 60000, 60000], JSON.stringify(over))
  }
})

test('Nach Einheiten: Ein Zimmer, das nicht teilnimmt, zählt neben einer Wohnung außerhalb nicht als außerhalb', () => {
  // C ein Drittel nach Fläche, F mit zwei Zimmern: teilnehmende Fläche A 50, C 50, Z1 25. C 480 €, bleiben 720 € für zwei Einheiten: A 360 €.
  const units = [unit('A'), unit('C', { participates: false }), unit('F'), unit('Z1', { areaM2: 25, parentUnitId: 'F' }), unit('Z2', { areaM2: 25, parentUnitId: 'F' })]
  const s = house(units, ['A', 'C', 'Z1', 'Z2'].map((id) => tenancy(id)), cost({ key: 'units', participantUnitIds: ['A', 'C', 'Z1'] }))
  near(split(s, ['A']), [0, 36000, 84000])
  near(split(s, ['A', 'C', 'Z1', 'Z2']), [0, 120000, 0])
})

test('Vorwegabzug für Gewerbe, die einzige Wohnung zeitweise außerhalb: Ist alles unentgeltlich vermietet, bleibt nichts abziehbar (#1490)', () => {
  // A und B Läden, C die einzige Wohnung, ab 01.07. außerhalb, 30 % vorweg: an jedem Tag 360 € für die Läden, je 180 €, und 840 € für C.
  const s = house([unit('A', SHOP), unit('B', SHOP), unit('C', from('2025-07-01', 'ausgenommen'))], ['A', 'B', 'C'].map((id) => tenancy(id)), cost({ commercialShare: { mode: 'percent', basisPoints: 3000 } }))
  near(split(s, ['A']), [0, 18000, 102000], 'nur A')
  near(split(s, ['C']), [0, 84000, 36000], 'nur C')
  near(split(s, ['A', 'B', 'C']), [0, 120000, 0], 'alle')
  // Kauf am 01.07.: In der Besitzzeit ist C immer außerhalb.
  near(split(s, ['A'], BOUGHT), [0, 18000, 102000], 'nur A, Kauf')
  near(split(s, ['A', 'B', 'C'], BOUGHT), [0, 120000, 0], 'alle, Kauf')
})

test('Eigennutzung neben einer Zeit außerhalb: Der private Teil ist nie mehr als der Teil seiner Tage (#1467)', () => {
  // A mit 4 Personen bis 30.06. selbst genutzt, danach außerhalb und vermietet.
  const a = unit('A', { ...from('2025-07-01', 'ausgenommen', 'eigen'), selfUsed: true, participates: false, selfPersons: 4 })
  const later = tenancy('A', { start: '2025-07-01', persons: 4 })
  // B ganzjährig selbst genutzt: bis 30.06. alles privat (595,07 €), danach B die Hälfte nach Fläche (302,47 €).
  for (const key of ['area', 'units', 'persons'] as const) near(split(house([a, unit('B', OWN)], [later], cost({ key })), ['A']), [89753, 30247, 0], key)
  // B vermietet an eine Person: A ist ab 01.07. außerhalb und nimmt nach Fläche die Hälfte von 604,93 €, 302,47 €. Den Rest, 897,53 €, teilen alle Personentage
  // des Jahres (#1592): A 724 von 724 + 365, 596,71 €.
  near(split(house([a, unit('B')], [later, tenancy('B')], cost({ key: 'persons' })), ['A', 'B']), [59671, 60329, 0], 'B vermietet')
  // Vorwegabzug, A bis 31.08. selbst genutzt mit Umbau am 01.03., B eigener Laden: Die Wohnseite, 77 %,
  // gibt es nur im Januar und Februar, sie ist ganz privat. Der Laden, 23 %, bis 31.08. ganz (243/365) und danach zur Hälfte: zusammen 96,16 % (#1528).
  const rebuilt = unit('A', { ...from('2025-09-01', 'ausgenommen', 'eigen'), selfUsed: true, participates: false, kind: 'wohnung', kindChanges: [{ from: '2025-03-01', kind: 'gewerbe' }] })
  near(split(house([rebuilt, unit('B', { ...OWN, ...SHOP })], [tenancy('A', { start: '2025-09-01' })], cost({ commercialShare: { mode: 'percent', basisPoints: 2300 } })), []), [115387, 0, 4613], 'Vorwegabzug')
})

test('Nach Zähler ohne Verbrauch in der Besitzzeit: Auch eine Wohnung, die das ganze Jahr außerhalb ist, zählt nach Fläche (#1441)', () => {
  const stands = (id: string): Stands => [`m${id}`, id, ['2024-12-31', 0], ['2025-06-30', 50], ['2025-12-31', 50]]
  const s = house([unit('A'), unit('B', { participates: false })], [tenancy('A'), tenancy('B')], cost(WATER), [stands('A'), stands('B')])
  near(split(s, ['A'], BOUGHT), [0, 60000, 60000], 'nur A')
  near(split(s, ['B'], BOUGHT), [0, 60000, 60000], 'nur B')
  near(split(s, ['A', 'B'], BOUGHT), [0, 120000, 0], 'beide')
})

test('Nach Geräten, nur eine Wohnung hat eines, daneben eine Einheit außerhalb: Sie trägt den ganzen Rest, vermietet wie selbst genutzt', () => {
  // Rauchmelder nur in A, A ab 01.07. selbst genutzt, C ganzjährig außerhalb. C 400 €. Bis 30.06. trägt der Mieter von A den Rest (396,71 €),
  // danach ist er privat (403,29 €). B hat kein Gerät und trägt nichts.
  const s = house([unit('A', from('2025-07-01', 'eigen')), unit('B'), unit('C', { participates: false })], ['A', 'B', 'C'].map((id) => tenancy(id)), cost({ key: 'devices', deviceKind: 'smokeAlarm' }))
  const equipment = [{ id: 'q', unitId: 'A', kind: 'smokeAlarm', label: 'x', quantity: 1, installedOn: '2015-01-01', removedOn: null, ownership: 'owned', responsible: null }] as unknown as NonNullable<Snapshot['equipment']>
  near(split(s, ['A', 'B', 'C'], { equipment }), [40329, 79671, 0], 'alle')
  near(split(s, ['B'], { equipment }), [40329, 0, 79671], 'nur B')
})

const stands = (id: string, unitId: string | null, ...v: [string, number][]): Stands => [id, unitId, ...v]
const [START, HALF, END] = ['2024-12-31', '2025-06-30', '2025-12-31']

test('Kaufjahr: Fehlt in der Besitzzeit niemandem ein Messwert, geht der Rest des Hauptzählers nach Fläche an alle (#1509)', () => {
  // Kauf 01.07., danach Hauptzähler 100 m³, A 30, die eigene Wohnung S 30: Rest 40. Je m³ 12 €: je 360 €, dazu je die Hälfte vom Rest (480 €). In
  // der Abrechnung des Jahres fehlt S der Stand vom Jahresbeginn; sie führt deshalb den ganzen Rest als Eigenanteil.
  const water = (own: Stands): SnapshotSource => house([unit('A'), unit('S', OWN)], [tenancy('A')], cost(WATER), [stands('H', null, [START, 0], [HALF, 100], [END, 200]), stands('mA', 'A', [START, 0], [HALF, 30], [END, 60]), own])
  const late = water(stands('mS', 'S', [HALF, 0], [END, 30]))
  near(split(late, ['A'], BOUGHT), [60000, 60000, 0], 'verbilligt')
  near(split(late, [], BOUGHT), [60000, 0, 60000], 'ohne verbilligte Wohnung')
  // Fehlt ihr in der Besitzzeit ein Tag, ist der Rest ganz ihr Verbrauch.
  near(split(water(stands('mS', 'S', ['2025-07-01', 0], [END, 30])), ['A'], BOUGHT), [84000, 36000, 0], 'ein Tag fehlt')
})

test('Rest des Hauptzählers nach Fläche, die Wohnungen außerhalb: Er geht auch dann nach Fläche an sie', () => {
  const s = (out: Partial<SnapshotUnit>): SnapshotSource => house([unit('A', out), unit('B', out)], [tenancy('A'), tenancy('B')],
    cost({ ...WATER, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: [] } }), [stands('H', null, [START, 0], [END, 200]), stands('mA', 'A', [START, 0], [END, 30]), stands('mB', 'B', [START, 0], [END, 90])])
  near(split(s(from('2025-07-01', 'ausgenommen')), ['A', 'B']), [0, 120000, 0], 'ab 01.07.')
  near(split(s({ participates: false }), ['A', 'B']), [0, 120000, 0], 'ganzjährig')
  // Je m³ 6 €: A misst 30 m³ (180 €), dazu die Hälfte des Rests von 80 m³ (240 €)
  near(split(s({ participates: false }), ['A']), [0, 42000, 78000], 'ganzjährig, nur A')
  near(split(s(from('2025-01-02', 'ausgenommen')), ['A']), [0, 42000, 78000], 'ab 02.01., nur A')
})

test('Rest des Hauptzählers nach Fläche, zeitweise sind alle Wohnungen außerhalb: Für diese Zeit gehört er ihnen, vorher auch der einen (#163)', () => {
  // A ganz außerhalb, B bis 30.06. selbst genutzt, danach vermietet und außerhalb. 6 € je m³, A und B je 60 m³, Rest 80 m³ (480 €). Nach Fläche
  // gehört er das ganze Jahr A und B je zur Hälfte, auch solange nur A außerhalb ist. Privat: 240 × 181/365 = 119,01 €, mit den 30 m³ (180 €) von B 299,01 €.
  // A: 60 m³ (360 €) und 240 €.
  const s = house([unit('A', { participates: false }), unit('B', from('2025-07-01', 'ausgenommen', 'eigen'))], [tenancy('A'), tenancy('B', { start: '2025-07-01' })],
    cost({ ...WATER, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: [] } }),
    [stands('H', null, [START, 0], [HALF, 100], [END, 200]), stands('mA', 'A', [START, 0], [HALF, 30], [END, 60]), stands('mB', 'B', [START, 0], [HALF, 30], [END, 60])])
  near(split(s, []), [29901, 0, 90099], 'ohne verbilligte Wohnung')
  near(split(s, ['A']), [29901, 60000, 30099], 'A verbilligt')
  // Kauf am 02.01.: Hauptzähler 199,448 m³, eigen 29,834 m³ und vom Rest (79,779 m³) die Hälfte von 180 der 364 Tage, 19,726 m³: 298,18 €, kein Sprung.
  near(split(s, [], { ownership: { from: '2025-01-02' } }), [29818, 0, 90182], 'Kauf am 02.01.')
})

test('Nach Geräten, zeitweise hat niemand eines, eine Einheit ist außerhalb: Diese Zeit geht nach Fläche', () => {
  // Rauchmelder überall erst ab 01.03., C im Januar außerhalb. Januar nach Fläche, danach je ein Gerät: jede Wohnung 400 €.
  const s = (a: Partial<SnapshotUnit>): SnapshotSource => house([unit('A', a), unit('B'), unit('C', from('2025-02-01', 'vermietet', 'ausgenommen'))], ['A', 'B', 'C'].filter((id) => id !== 'A' || !a.selfUsed).map((id) => tenancy(id)), cost({ key: 'devices', deviceKind: 'smokeAlarm' }))
  const equipment = ['A', 'B', 'C'].map((unitId) => ({ id: `q${unitId}`, unitId, kind: 'smokeAlarm', label: 'x', quantity: 1, installedOn: '2025-03-01', removedOn: null, ownership: 'owned', responsible: null })) as unknown as NonNullable<Snapshot['equipment']>
  near(split(s({}), ['A', 'B', 'C'], { equipment }), [0, 120000, 0], 'alle')
  near(split(s(OWN), ['B', 'C'], { equipment }), [40000, 80000, 0], 'A selbst genutzt')
})

// 40 % vorweg für den Laden. Er ist ab `date` Wohnung und hat als Einziger einen Rauchmelder; bis dahin steht auf der Seite der Wohnungen nur S ohne Gerät.
const rebuilt = (date: string, s: Partial<SnapshotUnit>, over: Partial<SnapshotCostItem> = {}, l: Partial<SnapshotUnit> = {}): SnapshotSource =>
  house([unit('S', s), unit('L', { ...SHOP, kindChanges: [{ from: date, kind: 'wohnung' }], ...l })], [...(s.selfUsed ? [] : [tenancy('S')]), tenancy('L')], cost({ key: 'devices', deviceKind: 'smokeAlarm', commercialShare: { mode: 'percent', basisPoints: 4000 }, ...over }))
const ONE_ALARM: Partial<Snapshot> = { equipment: [{ id: 'q', unitId: 'L', kind: 'smokeAlarm', label: 'x', quantity: 1, installedOn: '2015-01-01', removedOn: null, ownership: 'owned', responsible: null }] as unknown as NonNullable<Snapshot['equipment']> }

test('Nach Geräten mit Vorwegabzug und Umbau: Der Teil einer Seite ohne Gerät gehört ihrer Wohnung, nicht dem Laden (#1494)', () => {
  // Umbau 01.12.: 720 € × 334/365 = 658,85 € für S, der Laden 480 € + 61,15 € = 541,15 €.
  near(split(rebuilt('2025-12-01', OWN), [], ONE_ALARM), [65885, 0, 54115], 'S selbst genutzt')
  near(split(rebuilt('2025-12-01', OWN), ['L'], ONE_ALARM), [65885, 54115, 0], 'S selbst genutzt, Laden unentgeltlich')
  near(split(rebuilt('2025-12-01', {}), ['S'], ONE_ALARM), [0, 65885, 54115], 'S unentgeltlich')
  // Steht S leer, bleibt ihr Teil abziehbar.
  const empty = rebuilt('2025-12-01', {})
  near(split({ ...empty, tenancies: empty.tenancies.filter((t) => t.unitId === 'L') }, ['L'], ONE_ALARM), [0, 54115, 65885], 'S leer')
  // Ein Tag mehr oder weniger ändert den privaten Teil um 720 €/365 = 1,97 €.
  near(split(rebuilt('2025-12-31', OWN), [], ONE_ALARM), [71803, 0, 48197], 'Umbau 31.12.')
  near(split(rebuilt('2025-12-30', OWN), [], ONE_ALARM), [71605, 0, 48395], 'Umbau 30.12.')
  near(split(rebuilt('2025-01-02', OWN), [], ONE_ALARM), [197, 0, 119803], 'Umbau 02.01.')
  // Kauf am 01.07.: Die Wohnseite gibt es an allen 184 Tagen, 720 €, den Laden an 153, 480 € × 153/184 = 399,13 €. S trägt 153/184 der 720 €, 598,70 €,
  // auf 1.200 € gerechnet 641,96 € (#1528).
  near(split(rebuilt('2025-12-01', OWN), ['L'], { ...ONE_ALARM, ...BOUGHT }), [64196, 55804, 0], 'Kauf 01.07.')
})

test('Vorwegabzug und Umbau, die einzige Wohnung ohne Personen oder ohne Fläche: Dieselbe Regel (#1494)', () => {
  // S ist verbilligt und ohne Personenzahl: 658,85 € wie oben, im Dezember neben L mit einer Person nach Fläche die Hälfte von 61,15 € (#1617).
  const people = rebuilt('2025-12-01', {}, { key: 'persons' })
  near(split({ ...people, tenancies: people.tenancies.map((t) => (t.unitId === 'S' ? { ...t, persons: 0 } : t)) }, ['S']), [0, 68942, 51058], 'Personen')
  near(split(rebuilt('2025-12-01', { ...OWN, areaM2: 0 }, { key: 'area' }), []), [65885, 0, 54115], 'Fläche')
})

test('Vorwegabzug, der Laden bleibt das ganze Jahr ein Laden: Der Teil der Wohnung ohne Gerät gehört ihr, auch wenn die Abrechnung nichts verteilt (#1494)', () => {
  const kept = (s: Partial<SnapshotUnit>, over: Partial<SnapshotCostItem> = {}, more: SnapshotUnit[] = []): SnapshotSource => {
    const x = rebuilt('2025-12-01', s, over)
    return { ...x, units: [...x.units.map((u) => ({ ...u, kindChanges: undefined })), ...more], tenancies: [...x.tenancies, ...more.map((u) => tenancy(u.id))] }
  }
  // 40 % vorweg sind 480 € für den Laden, 720 € für S. Umbau am 31.12.: 718,03 €, ein Tag weniger.
  assert.ok(computeSettlement({ ...snapshotOf(kept(OWN), YEAR), ...ONE_ALARM }).landlord.rows[0]?.landlordParts?.some((p) => p.reason === 'noBasis'), 'Die Abrechnung verteilt nichts')
  near(split(kept(OWN), [], ONE_ALARM), [72000, 0, 48000], 'S selbst genutzt')
  near(split(kept(OWN), ['L'], ONE_ALARM), [72000, 48000, 0], 'S selbst genutzt, Laden unentgeltlich')
  near(split(kept({}), ['S'], ONE_ALARM), [0, 72000, 48000], 'S unentgeltlich')
  near(split(kept({}), ['S', 'L'], ONE_ALARM), [0, 120000, 0], 'alles unentgeltlich')
  // Zwei Wohnungen, S 50 und T 100 m²: S ein Drittel von 720 €. S bis 30.06. selbst genutzt, danach vermietet: 240 € × 181/365 = 119,01 €.
  near(split(kept(OWN, {}, [unit('T', { areaM2: 100 })]), ['T'], ONE_ALARM), [24000, 48000, 48000], 'zwei Wohnungen')
  near(split(kept(from('2025-07-01', 'vermietet', 'eigen'), {}, [unit('T', { areaM2: 100 })]), ['S'], ONE_ALARM), [11901, 12099, 96000], 'Wechsel am 01.07.')
  // Kauf am 01.07.: In der Besitzzeit ist es dasselbe Verhältnis.
  near(split(kept(OWN), ['L'], { ...ONE_ALARM, ...BOUGHT }), [72000, 48000, 0], 'Kauf')
  // Nach Personen, niemand in S gemeldet, und nach Fläche ohne eingetragene Fläche
  const people = kept({}, { key: 'persons' })
  near(split({ ...people, tenancies: people.tenancies.map((t) => (t.unitId === 'S' ? { ...t, persons: 0 } : t)) }, ['S']), [0, 72000, 48000], 'Personen')
  near(split(kept({ ...OWN, areaM2: 0 }, { key: 'area' }), []), [72000, 0, 48000], 'Fläche')
  // Ist gar keine Einheit Gewerbe, hat der Vorwegabzug keine zweite Seite: Fläche, S ein Drittel.
  const flats = house([unit('S', OWN), unit('T', { areaM2: 100 })], [tenancy('T')], cost({ key: 'devices', deviceKind: 'smokeAlarm', commercialShare: { mode: 'percent', basisPoints: 4000 } }))
  near(split(flats, ['T'], { equipment: [] }), [40000, 80000, 0], 'kein Gewerbe')
  // Ohne Vorwegabzug bleibt es bei der Fläche.
  near(split(kept(OWN, { commercialShare: undefined }), [], { equipment: [] }), [60000, 0, 60000], 'ohne Vorwegabzug')
})

test('Vereinbarte Anteile: Ein Maßstab für alle Einheiten, auch 0 % ist ein Anteil (#1497)', () => {
  // A das ganze Jahr außerhalb mit 40 %, E selbst genutzt. Die Abrechnung verteilt nichts, denn in ihr trägt niemand einen Anteil. Was die Anteile
  // offen lassen (60 %, 720 €), geht nach Fläche an beide (#1509): A 480 + 360 €, E 360 €.
  const of = (customShares: Record<string, number>, more: Partial<Snapshot> = {}) => split(house([unit('A', AWAY), unit('E', OWN)], [tenancy('A')], cost({ key: 'custom', customShares })), ['A'], more)
  near(of({ A: 40, E: 0 }), [36000, 84000, 0], 'E mit 0 %')
  near(of({ A: 40, E: 0 }, BOUGHT), [36000, 84000, 0], 'E mit 0 %, Kauf')
  // Zufallsbestand 940140: 955,59 €, Verkauf im April, A 50 m² außerhalb mit 40 %, B 81,3 m² bis 31.07. selbst genutzt mit 0 %: A 382,24 € und
  // vom Rest (573,35 €) 50/131,3, das sind 218,34 €.
  const seed = (customShares: Record<string, number>) => split(house([unit('A', AWAY), unit('B', { areaM2: 81.3, ...from('2025-08-01', 'vermietet', 'eigen') })], [tenancy('A')], cost({ key: 'custom', amountCents: 95559, customShares })), ['A'], { ownership: { transferMonth: '2025-04' } })
  near(seed({ A: 40, B: 0 }), [35502, 60057, 0], '940140')
  near(seed({ A: 40 }), [59169, 36390, 0], '940140, B ohne Anteil')
  // Für E ist nichts vereinbart: Für beide gilt die Fläche, je die Hälfte.
  near(of({ A: 40 }), [60000, 60000, 0], 'E ohne Anteil')
  // Offen sind 35 %, 420 €: je 210 €.
  near(of({ A: 40, E: 25 }), [51000, 69000, 0], 'E mit 25 %')
  // Die Abrechnung verteilt: A außerhalb, E 25 %, für B fehlt der Anteil. A und E je ein Drittel nach Fläche.
  const three = (customShares: Record<string, number>) => split(house([unit('A', AWAY), unit('E', OWN), unit('B')], [tenancy('A'), tenancy('B')], cost({ key: 'custom', customShares })), ['A'])
  near(three({ A: 40, E: 25 }), [40000, 40000, 40000], 'B ohne Anteil')
  // Offen sind 420 €, je Wohnung 140 €; danach 480 €, je 160 €.
  near(three({ A: 40, E: 25, B: 0 }), [44000, 62000, 14000], 'B mit 0 %')
  near(three({ A: 0, E: 25, B: 35 }), [46000, 16000, 58000], 'A mit 0 %')
  // Über 100 % verteilt die Abrechnung nichts, und die Anteile sagen nichts: Fläche, wie bisher.
  near(three({ A: 60, E: 60, B: 60 }), [40000, 40000, 40000], 'über 100 %')
  const over = house([unit('A', { areaM2: 100 }), unit('E', OWN)], [tenancy('A')], cost({ key: 'custom', customShares: { A: 60, E: 60 } }))
  near(split(over, ['A']), [40000, 80000, 0], 'über 100 %, niemand außerhalb')
})

test('Vereinbarte Anteile zusammen 100 %: Ein leeres Feld zählt als 0, darunter bleibt es bei der Fläche (#1497)', () => {
  // A 60 %, ab 01.02. außerhalb (31 + 334 Tage), S 40 % selbst genutzt, B leer stehend ohne Eintrag: S 1.200 × 40 % = 480 €, A 720 €, B nichts.
  const of = (customShares: Record<string, number>, more: Partial<SnapshotUnit> = from('2025-02-01', 'ausgenommen'), b: Partial<SnapshotUnit> = {}) => split(house([unit('A', more), unit('S', OWN), unit('B', b)], [tenancy('A')], cost({ key: 'custom', customShares })), ['A'])
  near(of({ A: 60, S: 40 }), [48000, 72000, 0], 'B ohne Eintrag')
  near(of({ A: 60, S: 40, B: 0 }), [48000, 72000, 0], 'B mit 0 %')
  near(of({ A: 60, S: 40 }, AWAY), [48000, 72000, 0], 'A das ganze Jahr außerhalb')
  // 95 %: Für B fehlt ein Anteil. 31 Tage laut Abrechnung (S 35 %, A 60 %), 334 Tage nach Fläche je ein Drittel: S 420 × 31/365 + 400 × 334/365 = 401,70 €.
  // Von den offenen 5 % der 31 Tage (5,10 €) trägt jede ein Drittel, 1,70 € (#1509).
  near(of({ A: 60, S: 35 }), [40340, 42888, 36772], 'zusammen 95 %')
  // Der Anteil einer Wohnung, die es nicht mehr gibt, füllt nichts auf.
  near(of({ A: 60, S: 0, X: 40 }, AWAY), [40000, 40000, 40000], 'Anteil einer gelöschten Wohnung')
  // 70/70: Die Abrechnung verteilt (S 70 % von 1.200 €, A steht außerhalb), jeder Anteil zählt mit 70/140.
  near(split(house([unit('A', AWAY), unit('S', OWN)], [tenancy('A')], cost({ key: 'custom', customShares: { A: 70, S: 70 } })), ['A']), [60000, 60000, 0], '70/70')
  // Mit B (0 %) wäre es nach Fläche ein Drittel; die Anteile sagen die Hälfte.
  near(of({ A: 70, S: 70, B: 0 }, AWAY), [60000, 60000, 0], '70/70/0')
  // S ohne eingetragene Fläche: Der Anteil gilt trotzdem.
  near(of({ A: 40, S: 60, B: 0 }, AWAY), [72000, 48000, 0], 'S mit 60 %')
  near(split(house([unit('A', AWAY), unit('S', { ...OWN, areaM2: 0 })], [tenancy('A')], cost({ key: 'custom', customShares: { A: 40, S: 60 } })), ['A']), [72000, 48000, 0], 'S ohne Fläche')
})

test('Verteilt die Abrechnung vereinbarte Anteile nicht, nennt der Rechenweg sie statt der Fläche (#1497)', () => {
  const steps = (S: number | undefined) => taxReport(snapshotOf(house([unit('A', AWAY), unit('S', OWN)], [tenancy('A')], cost({ key: 'custom', customShares: { A: 40, ...(S === undefined ? {} : { S }) } })), YEAR)).expenses.items[0]?.steps.map((x) => x.value).join('\n') ?? ''
  assert.match(steps(0), /nicht verteilt; aufgeteilt wird deshalb nach den vereinbarten Anteilen\.\nnach vereinbarten Anteilen und Tagen/)
  assert.match(steps(undefined), /nicht verteilt; aufgeteilt wird deshalb nach Fläche\./)
})

test('Eigene Wohnung ohne Einzelbetrag und ohne Fläche: zu gleichen Teilen, neben einer Wohnung mit Fläche nur mit Hinweis (#1493)', () => {
  const of = (units: SnapshotUnit[]) => {
    const s = snapshotOf(house(units, [tenancy('A')], cost({ key: 'amounts', tenancyAmounts: { a: 60000 } })), YEAR)
    const item = taxReport(s).expenses.items.find((x) => x.costItemId === 'p') ?? assert.fail('Position fehlt')
    return { cents: item.privateCents, steps: item.steps.map((x) => x.value).join('\n'), warnings: computeSettlement(s).warnings.join('\n') }
  }
  const bare = { ...OWN, areaM2: 0 }
  // Nur S hat keinen Betrag: Die offenen 600 € sind ganz privat.
  const alone = of([unit('A'), unit('S', bare)])
  assert.equal(alone.cents, 60000)
  assert.match(alone.steps, /zu gleichen Teilen/)
  assert.doesNotMatch(alone.steps, /nach Wohnfläche und Tagen/)
  // B steht leer und hat eine Fläche: Der Teil von S lässt sich nicht bestimmen, und das steht da.
  const beside = of([unit('A'), unit('B'), unit('S', bare)])
  assert.equal(beside.cents, 0)
  assert.match(beside.steps, /nicht aufteilbar: Für S ist weder ein Einzelbetrag noch eine Fläche eingetragen/)
  // Eine zweite eigene Wohnung mit Fläche trägt die 600 €, S bleibt mit Hinweis außen vor.
  const both = of([unit('A'), unit('E', OWN), unit('S', bare)])
  assert.equal(both.cents, 60000)
  assert.match(both.steps, /nicht aufteilbar: Für S ist/)
  // Die Warnung der Abrechnung sagt dasselbe und nur, wo die Fläche fehlt.
  for (const x of [alone, beside, both]) assert.match(x.warnings, /Für S ist keine Fläche eingetragen/)
  const sized = of([unit('A'), unit('S', OWN)])
  assert.doesNotMatch(sized.warnings, /keine Fläche eingetragen/)
  assert.doesNotMatch(sized.steps, /nicht aufteilbar|zu gleichen Teilen/)
  // Lassen die Beträge nichts offen, fehlt auch nichts.
  const full = taxReport(snapshotOf(house([unit('A'), unit('B'), unit('S', bare)], [tenancy('A')], cost({ key: 'amounts', tenancyAmounts: { a: 120000 } })), YEAR)).expenses.items.find((x) => x.costItemId === 'p')
  assert.doesNotMatch(JSON.stringify(full?.steps), /nicht aufteilbar/)
})

test('Nach Personen mit Vorwegabzug, die Abrechnung verteilt nichts: Auf der Seite der Wohnungen gilt die Fläche, auch neben einer leeren oder eigenen ohne Personen (#1494)', () => {
  // Laden 480 €. Auf der anderen Seite hat niemand Personen, je Wohnung 360 €.
  const L = unit('L', SHOP)
  const of = (other: SnapshotUnit) => split(house([other, unit('B'), L], [{ ...tenancy('B'), persons: 0 }, tenancy('L')], cost({ key: 'persons', commercialShare: { mode: 'percent', basisPoints: 4000 } })), ['B'])
  near(of(unit('S', { ...OWN, selfPersons: 0 })), [36000, 36000, 48000], 'eigene mit 0 Personen')
  near(of(unit('V')), [0, 36000, 84000], 'leer')
  near(of(unit('S', OWN)), [72000, 0, 48000], 'eigene mit einer Person')
})

test('Sonderlagen der Verteilung, je von Hand gerechnet (#1493, #1494, #1497)', () => {
  const D: Partial<SnapshotCostItem> = { key: 'devices', deviceKind: 'smokeAlarm', commercialShare: { mode: 'percent', basisPoints: 4000 } }
  const device = (unitId: string) => ({ equipment: [{ id: `q${unitId}`, unitId, kind: 'smokeAlarm' as const, label: 'Melder', quantity: 1, installedOn: '2015-01-01', removedOn: null, ownership: 'owned' as const, responsible: null }] })
  // Alle Anteile 0 %, niemand außerhalb: Vereinbart ist nichts, also Fläche.
  near(split(house([unit('A'), unit('S', OWN)], [tenancy('A')], cost({ key: 'custom', customShares: { A: 0, S: 0 } })), []), [60000, 0, 60000], 'alle 0 %')
  // B das ganze Jahr außerhalb, S selbst genutzt, Laden mit Gerät: Die 60 % der Wohnungen teilen S und B, der Laden behält seine 40 %.
  near(split(house([unit('S', OWN), unit('B', AWAY), unit('L', SHOP)], [tenancy('B'), tenancy('L')], cost(D)), ['B', 'L'], device('L')), [36000, 84000, 0], 'B außerhalb')
  // B erst ab 01.07. außerhalb: Das ändert nichts, S hat an jedem Tag die Hälfte der Wohnungsseite.
  near(split(house([unit('S', OWN), unit('B', from('2025-07-01', 'ausgenommen')), unit('L', SHOP)], [tenancy('B'), tenancy('L')], cost(D)), ['B', 'L'], device('L')), [36000, 84000, 0], 'B ab Juli außerhalb')
  // Der eigene Laden hat ein Gerät, die Wohnung keines: Der Laden trägt den Vorwegabzug.
  near(split(house([unit('S', { ...OWN, ...SHOP }), unit('B')], [tenancy('B')], cost(D)), [], device('S')), [48000, 0, 72000], 'eigener Laden')
  // Eigenes Zimmer ohne Betrag neben einem vermieteten mit 600 €: Der offene Rest ist seiner.
  near(split(house([unit('F'), unit('R1', { areaM2: 25, parentUnitId: 'F' }), unit('R2', { ...OWN, areaM2: 25, parentUnitId: 'F' })], [tenancy('R1')], cost({ key: 'amounts', tenancyAmounts: { r1: 60000 } })), []), [60000, 0, 60000], 'eigenes Zimmer')
  // Dieselbe Lage, nur L unentgeltlich: 480 €.
  near(split(house([unit('S', OWN), unit('B', from('2025-07-01', 'ausgenommen')), unit('L', SHOP)], [tenancy('B'), tenancy('L')], cost(D)), ['L'], device('L')), [36000, 48000, 36000], 'nur der Laden unentgeltlich')
})

test('Nach Personen: Tage, an denen niemand Personen hat, gehen nach Fläche an die beteiligten Einheiten (#1502)', () => {
  // A eine Person bis `end`, danach 0; B immer 0. 1.200 €, beide 50 m².
  const of = (end: string, next: string, cheap: string[], b: Partial<SnapshotUnit> = {}, more: Partial<Snapshot> = {}, held = true) => split(house([unit('A'), unit('B', b)],
    [{ ...tenancy('A'), end, persons: 1 }, { ...tenancy('A'), id: 'a2', start: next, persons: 0 }, ...(b.selfUsed || !held ? [] : [{ ...tenancy('B'), persons: 0 }])], cost({ key: 'persons' })), cheap, more)
  // 181 Tage trägt A allein (595,07 €), 184 Tage teilen sich beide (je 302,47 €).
  near(of('2025-06-30', '2025-07-01', ['A', 'B']), [0, 120000, 0], 'alles unentgeltlich')
  near(of('2025-06-30', '2025-07-01', ['A']), [0, 89753, 30247], 'A unentgeltlich')
  // Nur B unentgeltlich, ihr fehlt die Zahl: bis 30.06. nach Fläche 297,53 € (#1617), danach 302,47 €.
  near(of('2025-06-30', '2025-07-01', ['B']), [0, 60000, 60000], 'B unentgeltlich')
  // Ist B selbst genutzt und ohne Personen eingetragen, trägt sie in der Abrechnung diese Tage allein (#1421). Für die Steuer teilen sie sich beide (#1508).
  near(of('2025-06-30', '2025-07-01', ['A'], { ...OWN, selfPersons: 0 }), [30247, 89753, 0], 'B selbst genutzt')
  // Ein einzelner Tag mit einer Person ändert den Betrag um den halben Tag, 1,64 €.
  near(of('2025-01-01', '2025-01-02', ['A']), [0, 60164, 59836], 'nur am 01.01. eine Person')
  near(of('2025-12-30', '2025-12-31', ['A']), [0, 119836, 164], 'nur am 31.12. niemand')
  near(split(house([unit('A'), unit('B')], ['A', 'B'].map((id) => ({ ...tenancy(id), persons: 0 })), cost({ key: 'persons' })), ['A']), [0, 60000, 60000], 'das ganze Jahr niemand')
  // Kauf am 01.07.: In der Besitzzeit hat niemand Personen.
  near(of('2025-06-30', '2025-07-01', ['A'], {}, BOUGHT), [0, 60000, 60000], 'Kauf 01.07.')
  // Eine leere Wohnung zählt mit einer Person und bleibt abziehbar: Ab 01.07. fehlt dem zweiten Mietverhältnis in A die Zahl, nach Fläche 302,47 € (#1617). 897,53 € teilen A und der Leerstand, 181 und 365 Tage: 297,53 €.
  near(of('2025-06-30', '2025-07-01', ['A', 'B'], {}, {}, false), [0, 60000, 60000], 'B leer')
  // Ein leerer Stellplatz ohne Fläche hat keine Personen und keinen Teil.
  near(of('2025-06-30', '2025-07-01', ['A', 'B'], { kind: 'stellplatz', areaM2: 0 }, {}, false), [0, 120000, 0], 'leerer Stellplatz')
})

test('Nach Personen, der Mieter mit 0 Personen bleibt nach einer Eigennutzung: Seine Tage tragen nichts, die der eigenen Wohnungen alles (#1502, #1588)', () => {
  // E selbst genutzt. C bis 31.03. vermietet, 91 Tage selbst genutzt, ab 01.07. wieder vermietet. Die Abrechnung führt diese 184 Tage als Leerstand mit einer
  // Person; bewohnt ist C dort vom Mieter, der keine hat (#1588). Alle 456 Personentage sind eigene.
  const c = unit('C', { selfPersons: 1, usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2025-04-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' }] })
  for (const persons of [0, 1]) near(split(house([unit('E', OWN), c], [{ ...tenancy('C'), persons }], cost({ key: 'persons' })), ['C']).slice(2), [0], `${persons} Personen`)
  near(split(house([unit('E', OWN), c], [{ ...tenancy('C'), persons: 0 }], cost({ key: 'persons' })), ['C']), [120000, 0, 0], '0 Personen')
  // Kauf 01.07.: In der Besitzzeit hat nur E Personen, alles ist privat.
  near(split(house([unit('E', OWN), c], [{ ...tenancy('C'), persons: 0 }], cost({ key: 'persons' })), ['C'], BOUGHT), [120000, 0, 0], '0 Personen, Kauf')
})

test('Ohne eingetragene Fläche teilen die beteiligten Einheiten zu gleichen Teilen (#1502)', () => {
  const out = (id: string) => unit(id, { areaM2: 0, ...from('2025-07-01', 'ausgenommen') })
  near(split(house([out('A'), unit('B')], [tenancy('A'), tenancy('B')], cost({ key: 'units', participantUnitIds: ['A'] })), ['A']), [0, 120000, 0], 'nur A nimmt teil')
  near(split(house([out('A'), out('B')], [tenancy('A'), tenancy('B')], cost({ key: 'units' })), ['A']), [0, 60000, 60000], 'beide außerhalb')
})

test('Rest des Hauptzählers, den nach Personen niemand trägt oder nach Fläche keine Wohnung mit Fläche: nach der Regel für Tage ohne Menge (#1502)', () => {
  // Hauptzähler 100 m³, A und B je 40 m³ (480 €). Der Rest von 240 € geht je zur Hälfte an beide.
  const flats = (key: string, units: SnapshotUnit[], persons: number) => house(units, [tenancy('A', { persons }), tenancy('B', { persons })],
    cost({ ...WATER, meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [] } as NonNullable<SnapshotCostItem['meterRest']> }),
    [['H', null, ['2024-12-31', 0], ['2025-12-31', 100]], ['mA', 'A', ['2024-12-31', 0], ['2025-12-31', 40]], ['mB', 'B', ['2024-12-31', 0], ['2025-12-31', 40]]])
  near(split(flats('persons', [unit('A'), unit('B')], 0), ['A']), [0, 60000, 60000], 'nach Personen')
  near(split(flats('persons', [unit('A'), unit('B', { areaM2: 150 })], 0), ['A'], BOUGHT), [0, 54000, 66000], 'nach Personen, Kauf')
  near(split(flats('persons', [unit('A'), unit('B', { areaM2: 150 })], 0), ['A']), [0, 54000, 66000], 'nach Personen, B 150 m²')
  near(split(flats('area', [unit('A', { areaM2: 0 }), unit('B', { areaM2: 0 })], 1), ['A']), [0, 60000, 60000], 'ohne Fläche')
  // Bleibt der Rest ausdrücklich beim Vermieter, legt ihn die Abrechnung nicht um. Für die Steuer gehört er trotzdem beiden (#1509).
  near(split(flats('landlord', [unit('A'), unit('B')], 0), ['A', 'B']), [0, 120000, 0], 'beim Vermieter')
  near(split(flats('landlord', [unit('A'), unit('B')], 0), ['A']), [0, 60000, 60000], 'beim Vermieter, nur A')
})

test('Zimmer ohne Personen: Der Zähler ihrer Wohnung geht nach Fläche an die Zimmer (#1502)', () => {
  // B 60 m³, die Wohnung W 40 m³: 480 € für zwei gleich große Zimmer, je 240 €.
  const rooms = (more: Partial<Snapshot> = {}, cheap = ['B', 'Z2']) => split({ ...house([unit('B'), unit('W', { areaM2: 100, participates: false }), unit('Z1', { ...OWN, selfPersons: 0, parentUnitId: 'W' }), unit('Z2', { parentUnitId: 'W' })],
    [tenancy('B'), { ...tenancy('Z2'), persons: 0 }], cost({ key: 'meter', category: 'Wasser/Abwasser', meterType: 'kaltwasser', roomSplit: 'persons' })),
    meters: ['B', 'W'].map((id) => ({ id: `m${id}`, unitId: id, type: 'kaltwasser' as const, name: id })),
    readings: [['B', 60], ['W', 40]].flatMap(([id, value]) => [{ meterId: `m${id}`, date: '2024-12-31', value: 0 }, { meterId: `m${id}`, date: '2025-12-31', value: Number(value) }]) }, cheap, more)
  near(rooms(), [24000, 96000, 0], 'ganzes Jahr')
  near(rooms({}, ['B']), [24000, 72000, 24000], 'nur B unentgeltlich')
  near(rooms(BOUGHT), [24000, 96000, 0], 'Kauf')
})

test('Einzelbetrag eines Mietverhältnisses außerhalb der Besitzzeit und ohne Tag in der Abrechnung zählt nicht mit (#1501)', () => {
  // A bis 31.03. außerhalb. a0 bis 31.01. mit 200 €, a1 mit 400 €, B mit 600 €.
  const of = (cheap: string[], more: Partial<Snapshot> = {}) => split(house([unit('A', { participates: false, usageChanges: [{ from: '2025-04-01', usage: 'vermietet' }] }), unit('B')],
    [{ ...tenancy('A'), id: 'a0', end: '2025-01-31' }, { ...tenancy('A'), id: 'a1', start: '2025-02-01' }, tenancy('B')], cost({ key: 'amounts', tenancyAmounts: { a0: 20000, a1: 40000, [tenancy('B').id]: 60000 } })), cheap, more)
  near(of(['A', 'B']), [0, 120000, 0], 'ohne Kauf')
  near(of(['A', 'B'], { ownership: { from: '2025-03-01' } }), [0, 120000, 0], 'Kauf 01.03.')
  // Kauf einen Tag vor dem Auszug von a0: Von seinen 200 € zählt nur der eine Tag (6,45 €), der Betrag springt also nicht.
  // B 600 € × 335/365 = 550,68 €. 1.200 € × 406,45/957,14 = 509,58 €.
  near(of(['A', 'B'], { ownership: { from: '2025-01-31' } }), [0, 120000, 0], 'Kauf 31.01.')
  near(of(['A'], { ownership: { from: '2025-01-31' } }), [0, 50958, 69042], 'Kauf 31.01., nur A')
  // a1 wohnt seit dem 01.02. dort, auch im März außerhalb der Abrechnung: 306 von 334 Tagen in der Besitzzeit, 400 € × 306/334 = 366,47 €.
  // B 306 von 365: 600 € × 306/365 = 503,01 €. 1.200 € × 366,47/869,48 = 505,77 €.
  near(of(['A'], { ownership: { from: '2025-03-01' } }), [0, 50577, 69423], 'nur A unentgeltlich')
  // Verkauf Ende Januar, danach zieht der Vermieter in A ein; a1 steht nur in seiner Eigennutzung: Sein Betrag zählt nicht. a0 200 € und B 600 €, je 31 Tage von 90 und 365.
  const sold = house([unit('A', from('2025-04-01', 'eigen')), unit('B')], [tenancy('A', { id: 'a0', end: '2025-03-31' }), tenancy('A', { id: 'a1', start: '2025-04-01' }), tenancy('B')], amounts({ a0: 20000, a1: 40000, b: 60000 }))
  near(split(sold, ['A', 'B'], { ownership: { transferMonth: '2025-02' } }), [0, 120000, 0], 'Verkauf, danach Eigennutzung')
})

const amounts = (tenancyAmounts: Record<string, number>, over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => cost({ key: 'amounts', tenancyAmounts, ...over })
const AWAY = { participates: false }

test('Einzelbeträge, in der Besitzzeit liegt das ganze Haus außerhalb: Es zählen die Beträge der Mieter, die weiter dort wohnen (#1501)', () => {
  // A und B je 600 €, ab 01.03. nicht mehr in der Abrechnung. Ein Kauf am 28.02. oder am 01.03. ändert nichts: alles unentgeltlich, nichts abziehbar.
  const gone = from('2025-03-01', 'ausgenommen')
  const of = (day: string, amounts: Record<string, number>, b: Partial<SnapshotTenancy> = {}, cheap = ['A', 'B']) => split(house([unit('A', gone), unit('B', gone)], [tenancy('A'), tenancy('B', b)], cost({ key: 'amounts', tenancyAmounts: amounts })), cheap, { ownership: { from: day } })
  for (const day of ['2025-02-28', '2025-03-01', '2025-06-01']) near(of(day, { a: 60000, b: 60000 }), [0, 120000, 0], day)
  near(of('2025-06-01', { a: 90000, b: 30000 }, {}, ['A']), [0, 90000, 30000], 'A 900 €')
  // B ist vor dem Kauf ausgezogen: Sein Betrag gehört nicht in die Besitzzeit, A trägt alles.
  near(of('2025-06-01', { a: 90000, b: 30000 }, { end: '2025-02-15' }), [0, 120000, 0], 'B ausgezogen')
  // B nutzen Sie ab dem 01.03. selbst, A ist nicht mehr da: In der Besitzzeit gibt es nur Ihre Eigennutzung, alles ist privat.
  near(split(house([unit('A', gone), unit('B', from('2025-03-01', 'eigen'))], [tenancy('A', { end: '2025-02-28' }), tenancy('B')], cost({ key: 'amounts', tenancyAmounts: { a: 60000, b: 60000 }, participantUnitIds: ['B'] })), ['A'], { ownership: { from: '2025-06-01' } }), [120000, 0, 0], 'nur Eigennutzung')
  // Für A steht 0 €: Das ist eine Angabe, gekürzt wird nicht (#1441).
  near(of('2025-06-01', { a: 0, b: 120000 }, { end: '2025-02-15' }), [0, 0, 120000], 'A 0 €')
})

test('Einzelbeträge, eine Wohnung ist in der Besitzzeit außerhalb: Der Betrag ihres Mieters zählt weiter, der Tag des Kaufs ändert nichts (#1501)', () => {
  // A ab 01.03. außerhalb, der Mieter wohnt das ganze Jahr dort: 900 €, C 300 €. Beide wohnen jeden Tag der Besitzzeit, also bleibt es bei 900 zu 300.
  const gone = unit('A', from('2025-03-01', 'ausgenommen'))
  const days = [{}, ...['2025-02-28', '2025-03-01', '2025-07-01'].map((day) => ({ ownership: { from: day } })), { ownership: { transferMonth: '2025-07' } }]
  for (const more of days) {
    const of = (cheap: string[]) => split(house([gone, unit('C')], [tenancy('A'), tenancy('C')], amounts({ a: 90000, c: 30000 })), cheap, more)
    near(of(['A']), [0, 90000, 30000], `nur A, ${JSON.stringify(more)}`)
    near(of(['C']), [0, 30000, 90000], `nur C, ${JSON.stringify(more)}`)
    // Eigene Wohnung mit 400 €, A 800 €: 400 € privat, der Rest unentgeltlich. Ohne Betrag gehört ihr der offene Rest, hier 300 €.
    near(split(house([gone, unit('E', OWN)], [tenancy('A')], amounts({ a: 80000 }, { selfAmounts: { E: 40000 } })), ['A'], more), [40000, 80000, 0], `Eigenbetrag, ${JSON.stringify(more)}`)
    const all = [gone, unit('B', from('2025-03-01', 'ausgenommen'))]
    near(split(house([...all, unit('E', OWN)], [tenancy('A'), tenancy('B')], amounts({ a: 60000, b: 30000 })), ['A', 'B'], more), [30000, 90000, 0], `eigene ohne Betrag, ${JSON.stringify(more)}`)
    // Ohne eigene Wohnung gehört der offene Rest beiden Wohnungen (#1509).
    near(split(house(all, [tenancy('A'), tenancy('B')], amounts({ a: 60000, b: 30000 })), ['A', 'B'], more), [0, 120000, 0], `offener Rest, ${JSON.stringify(more)}`)
  }
  // Umgekehrt: bis 31.07. außerhalb, Verkauf Ende Juni.
  const back = unit('A', { participates: false, usageChanges: [{ from: '2025-08-01', usage: 'vermietet' }] })
  near(split(house([back, unit('E', OWN)], [tenancy('A')], amounts({ a: 80000 }, { selfAmounts: { E: 40000 } })), ['A'], { ownership: { transferMonth: '2025-07' } }), [40000, 80000, 0], 'Verkauf')
})

test('Einzelbeträge, Eigenbetrag und Mieterwechsel im Kaufjahr: Der Eigenbetrag bleibt, den Rest teilen die Mieter der Besitzzeit (#1507)', () => {
  // E 300 € bleiben privat, die übrigen 900 € teilen die Mieter nach ihrem Betrag in der Besitzzeit.
  const of = (a0: number, a1: number, cheap: string[], more: Partial<Snapshot>, end = '2025-06-30', start = '2025-07-01') => split(house([unit('A'), unit('C'), unit('E', OWN)],
    [tenancy('A', { id: 'a0', end }), tenancy('A', { id: 'a1', start }), tenancy('C')], amounts({ a0, a1, c: 20000 }, { selfAmounts: { E: 30000 } })), cheap, more)
  const sold: Partial<Snapshot> = { ownership: { transferMonth: '2025-07' } }
  for (const [a0, a1] of [[60000, 10000], [10000, 60000]] as const) for (const more of [{}, BOUGHT, sold]) near(of(a0, a1, ['A', 'C'], more), [30000, 90000, 0], `${a0}/${a1} ${JSON.stringify(more)}`)
  // Kauf: a1 100 €, C 200 € × 184/365 = 100,82 €. 900 € × 100,82/200,82 = 451,84 €. Verkauf: a0 600 €, C 200 € × 181/365 = 99,18 €; 900 € × 99,18/699,18 = 127,67 €.
  near(of(60000, 10000, ['C'], BOUGHT), [30000, 45184, 44816], 'Kauf, nur C')
  near(of(60000, 10000, ['C'], sold), [30000, 12767, 77233], 'Verkauf, nur C')
  // Eine zweite eigene Wohnung ohne Betrag ändert am Eigenbetrag nichts. Offen ist nichts, sie trägt nichts.
  const two = house([unit('A'), unit('E', OWN), unit('F', OWN)], [tenancy('A', { id: 'a0', end: '2025-06-30' }), tenancy('A', { id: 'a1', start: '2025-07-01' })], amounts({ a0: 60000, a1: 30000 }, { selfAmounts: { E: 30000 } }))
  near(split(two, ['A'], BOUGHT), [30000, 90000, 0], 'zweite eigene Wohnung')
  // In der Besitzzeit hat kein Mieter einen Betrag: Die 900 € gehören der Zeit ohne Betrag; steht A leer, bleiben sie abziehbar.
  const late = (tenancies: SnapshotTenancy[]) => split(house([unit('A'), unit('E', OWN)], tenancies, amounts({ a0: 90000 }, { selfAmounts: { E: 30000 } })), ['A'], BOUGHT)
  near(late([tenancy('A', { id: 'a0', end: '2025-06-30' }), tenancy('A', { id: 'a1', start: '2025-07-01' })]), [30000, 90000, 0], 'neuer Mieter ohne Betrag')
  near(late([tenancy('A', { id: 'a0', end: '2025-06-30' })]), [30000, 0, 90000], 'leer')
})

test('Einzelbeträge, Mieterwechsel: Den offenen Rest trägt das Mietverhältnis ohne Betrag, nicht die ganze Wohnung (#1451)', () => {
  // a1 bis 30.06. 300 €, danach a2 außerhalb; b 600 €. Offen sind 300 €, und nur a2 hat keinen Betrag.
  const units = [unit('A', from('2025-07-01', 'ausgenommen')), unit('B')]
  const tenancies = [tenancy('A', { id: 'a1', end: '2025-06-30' }), tenancy('A', { id: 'a2', start: '2025-07-01' }), tenancy('B')]
  for (const more of [{}, { a2: 30000 }] as Record<string, number>[]) {
    const s = house(units, tenancies, amounts({ a1: 30000, b: 60000, ...more }))
    near(split(s, ['A']), [0, 60000, 60000], 'nur A')
    near(split(s, ['A', 'B']), [0, 120000, 0], 'A und B')
  }
  // Haben alle einen Betrag, geht der Rest (100 €) nach Fläche an beide (#1509): B 600 + 50 €.
  near(split(house([unit('A'), unit('B')], tenancies, amounts({ a1: 30000, a2: 20000, b: 60000 })), ['A', 'B']), [0, 120000, 0], 'alle mit Betrag')
  near(split(house([unit('A'), unit('B')], tenancies, amounts({ a1: 30000, a2: 20000, b: 60000 })), ['B']), [0, 65000, 55000], 'alle mit Betrag, nur B')
  // Mit Leistungszeitraum bis 30.09.: Offen ist nur die Zeit von a2 bis 30.09.; b2 ab 01.10. liegt danach und trägt nichts.
  const timed = house([unit('A'), unit('B')], [...tenancies.slice(0, 2), tenancy('B', { end: '2025-09-30' }), tenancy('B', { id: 'b2', start: '2025-10-01' })], amounts({ a1: 30000, b: 60000 }, { serviceFrom: '2025-01-01', serviceTo: '2025-09-30' }))
  near(split(timed, ['A']), [0, 60000, 60000], 'Leistungszeitraum')
})

test('Einzelbeträge: Der offene Rest geht nach Fläche und Tagen an alle Wohnungen und Zeiten ohne Betrag (#1451)', () => {
  for (const a of [{}, AWAY]) {
    near(split(house([unit('A', a), unit('B')], [tenancy('A')], amounts({})), ['A']), [0, 60000, 60000], 'B leer, kein Betrag')
    near(split(house([unit('A', a), unit('B'), unit('C')], [tenancy('A'), tenancy('C')], amounts({ c: 40000 })), ['A']), [0, 40000, 80000], 'B leer, C 400 €')
  }
  // B bis 30.06. mit 300 €, danach leer (184 Tage); A 365 Tage ohne Betrag: 900 € × 365/549 = 598,36 €.
  near(split(house([unit('A'), unit('B')], [tenancy('A'), tenancy('B', { end: '2025-06-30' })], amounts({ b: 30000 })), ['A']), [0, 59836, 60164], 'B ab Juli leer')
  // Kauf am 01.07., b zog vorher aus: In der Besitzzeit hat niemand einen Betrag.
  near(split(house([unit('A', AWAY), unit('B')], [tenancy('A'), tenancy('B', { end: '2025-03-31' })], amounts({ b: 120000 })), ['A'], BOUGHT), [0, 60000, 60000], 'Kauf')
})

test('Rechenweg und Karte sagen, wem ein offener Rest gehört; die Abrechnung bleibt (#1493, #1494)', () => {
  const reportOf = (s: SnapshotSource, more: Partial<Snapshot> = {}) => taxReport({ ...snapshotOf({ ...s, units: s.units.map((u) => ({ ...u, localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] })) }, YEAR), ...more })
  const textOf = (r: ReturnType<typeof reportOf>): string => (r.expenses.items[0]?.steps ?? []).map((x) => `${x.label}: ${x.value}`).join('\n')
  const own = house([unit('A'), unit('E', OWN)], [tenancy('A')], amounts({ a: 60000 }))
  assert.match(textOf(reportOf(own)), /Für Ihre eigene Wohnung ist kein Einzelbetrag eingetragen\..*der Teil Ihrer Wohnung ist privat\. Das ist eine Auslegung\.\nEigenanteil \(privat\): 600,00 €/)
  assert.deepEqual(computeSettlement(snapshotOf(own, YEAR)).statements.map((x) => x.rows.map((r) => r.shareCents)), [[60000]])
  // Mit Betrag für alle steht nichts davon da.
  assert.doesNotMatch(textOf(reportOf(house([unit('A'), unit('E', OWN)], [tenancy('A')], amounts({ a: 60000 }, { selfAmounts: { E: 60000 } })))), /Auslegung/)
  assert.match(textOf(reportOf(rebuilt('2025-12-01', OWN), ONE_ALARM)), /Beim Vorwegabzug für Gewerbe gab es zeitweise.*\nEigenanteil \(privat\): 658,85 €/)
  const cheap = reportOf(rebuilt('2025-12-01', {}), ONE_ALARM)
  assert.match(textOf(cheap), /658,85 € Anteil s an der Zeit, in der auf dieser Seite des Vorwegabzugs niemand etwas trägt, × 100 % = 658,85 €/)
  assert.match((cheap.cheapRent?.units.find((u) => u.unitName === 'S')?.notes ?? []).join(), /misst der Schlüssel ganz oder zeitweise auf der Seite von S nichts/)
})

test('Einzelbeträge: Eine eigene Wohnung ohne Betrag trägt ihren Teil des offenen Rests privat (#1493)', () => {
  const two = [unit('A'), unit('E', OWN)]
  near(split(house(two, [tenancy('A')], amounts({ a: 60000 })), []), [60000, 0, 60000], 'Mieter 600 €')
  near(split(house(two, [tenancy('A')], amounts({})), []), [60000, 0, 60000], 'niemand')
  near(split(house(two, [tenancy('A')], amounts({})), ['A']), [60000, 60000, 0], 'niemand, A unentgeltlich')
  // Leere und eigene Wohnung nebeneinander, 50 und 100 m²: 600 € im Verhältnis 1 zu 2.
  near(split(house([unit('A'), unit('B'), unit('E', { ...OWN, areaM2: 100 })], [tenancy('A')], amounts({ a: 60000 })), []), [40000, 0, 80000], 'leer und eigen')
  // E erst ab 01.07. selbst genutzt, vorher leer: 184 von 365 Tagen, 302,47 €.
  near(split(house([unit('A'), unit('E', from('2025-07-01', 'eigen'))], [tenancy('A')], amounts({ a: 60000 })), []), [30247, 0, 89753], 'eigen ab Juli')
  // Haben beide einen Betrag, geht der Rest (400 €) nach Fläche an beide (#1509); zwei eigene Wohnungen, eine mit 200 €: der Rest von 400 € gehört der anderen.
  near(split(house(two, [tenancy('A')], amounts({ a: 60000 }, { selfAmounts: { E: 20000 } })), []), [40000, 0, 80000], 'eigener Betrag')
  near(split(house([...two, unit('F', OWN)], [tenancy('A')], amounts({ a: 60000 }, { selfAmounts: { E: 20000 } })), []), [60000, 0, 60000], 'zwei eigene')
  near(split(house([unit('E', OWN), unit('F', OWN)], [], amounts({})), []), [120000, 0, 0], 'alles selbst genutzt')
  // Kauf am 01.10., b zog vorher aus: A außerhalb, B leer, E selbst genutzt, je ein Drittel.
  near(split(house([unit('A', AWAY), unit('B'), unit('E', OWN)], [tenancy('A'), tenancy('B', { end: '2025-06-30' })], amounts({ b: 120000 })), ['A'], { ownership: { from: '2025-10-01' } }), [40000, 40000, 40000], 'Kauf')
})

test('Eigene Wohnung nimmt nicht teil, ihr Zähler hängt hinter dem Hauptzähler: Ihr Verbrauch ist privat (#1488)', () => {
  // 40 von 100 m³ sind 480 €. A trägt 40 m³ und den Rest von 20 m³.
  const s = house([unit('A'), unit('S', OWN)], [tenancy('A')], cost({ ...WATER, participantUnitIds: ['A'], meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: [] } }),
    [stands('H', null, [START, 0], [END, 100]), stands('mA', 'A', [START, 0], [END, 40]), stands('mS', 'S', [START, 0], [END, 40])])
  near(split(s, ['A']), [48000, 72000, 0], 'verbilligt')
  near(split(s, []), [48000, 0, 72000], 'ohne verbilligte Wohnung')
})

test('Kaufjahr: Zwischenzähler ohne Personen geht nach Fläche an die Einheiten, die ihn tragen sollten, ein lückenhafter Hauptzähler verteilt keinen Rest', () => {
  const [a, b] = [stands('mA', 'A', [START, 0], [HALF, 20], [END, 40]), stands('mB', 'B', [START, 0], [HALF, 10], [END, 20])]
  const rest = (over: Record<string, unknown>): Partial<SnapshotCostItem> => ({ ...WATER, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [], ...over } as NonNullable<SnapshotCostItem['meterRest']> })
  // Nach dem Kauf A 20, B 10, Gartenzähler 20 m³ für B nach Personen, dort wohnt niemand (#1502), Hauptzähler 40: kein Rest. A 20 von 50 m³ sind 480 €.
  const garden = house([unit('A'), unit('B')], [tenancy('A'), tenancy('B', { persons: 0 })], cost(rest({ subMeters: [{ meterId: 'G', target: { key: 'persons', unitIds: ['B'] } }] })), [stands('H', null, [START, 0], [HALF, 60], [END, 100]), a, b, stands('G', null, [START, 0], [HALF, 10], [END, 30])])
  garden.meters = garden.meters.map((m) => (m.id === 'G' ? { ...m, scope: 'common' } : m))
  near(split(garden, ['A', 'B'], BOUGHT), [0, 120000, 0], 'Zwischenzähler')
  near(split(garden, ['A'], BOUGHT), [0, 48000, 72000], 'Zwischenzähler, nur A unentgeltlich')
  // Soll ihn ausdrücklich der Vermieter tragen (20 von 50 m³, 480 €), geht er nach Fläche an beide (#1509): A 480 + 240 €.
  const kept = { ...garden, costItems: garden.costItems.map((x) => ({ ...x, ...rest({ subMeters: [{ meterId: 'G', target: 'landlord' }] }) })) }
  near(split(kept, ['A', 'B'], BOUGHT), [0, 120000, 0], 'Zwischenzähler beim Vermieter')
  near(split(kept, ['A'], BOUGHT), [0, 72000, 48000], 'Zwischenzähler beim Vermieter, nur A')
  // Der Hauptzähler ist erst ab 01.03. abgelesen: Es gelten nur die Wohnungszähler, A 20 von 30 m³.
  const late = house([unit('A', { areaM2: 20 }), unit('B', { areaM2: 80 })], [tenancy('A'), tenancy('B')], cost(rest({ key: 'area' })), [stands('H', null, ['2025-03-01', 0], [HALF, 60], [END, 160]), a, b])
  near(split(late, ['A'], BOUGHT), [0, 80000, 40000], 'Hauptzähler mit Lücke')
})

test('Kaufjahr, abgeschlossene Abrechnung: Ihr Eigenanteil zählt in der Besitzzeit im selben Verhältnis wie der heutige', () => {
  // Eigene Wohnung ab 01.04.: heute 600 € × 275/365 = 452,05 €, in der Besitzzeit ab 01.07. 600 €. Abgeschlossen sind 300 €: 600 × 300 / 452,05.
  const s = house([unit('A'), unit('S', { ...OWN, ...from('2025-04-01', 'eigen') })], [tenancy('A')], cost({ key: 'units' }))
  const closed = { closedSettlement: { selfUsedShareCents: 30000, selfUseByItem: { p: { selfCents: 30000, noBasis: false } }, itemTotals: { p: 120000 } } } as unknown as Partial<Snapshot>
  near(split(s, ['A'], { ...BOUGHT, ...closed }), [39818, 60000, 20182], 'eingefroren')
})

test('Kauf und Verkauf im selben Jahr: Es zählt die Zeit dazwischen', () => {
  // Kauf 01.03., Übergang im Oktober: 01.03. bis 30.09. sind 214 Tage, S davon bis 30.06. selbst genutzt, 122 Tage: 600 € × 122/214 = 342,06 €.
  const s = house([unit('A'), unit('S', from('2025-07-01', 'vermietet', 'eigen'))], [tenancy('A'), tenancy('S', { start: '2025-07-01' })], cost())
  near(split(s, ['A', 'S'], { ownership: { from: '2025-03-01', transferMonth: '2025-10' } }), [34206, 85794, 0], 'alles unentgeltlich')
  near(split(s, ['S'], { ownership: { from: '2025-03-01', transferMonth: '2025-10' } }), [34206, 25794, 60000], 'nur S')
})

test('„Nur Heizung“: Eigennutzung zählt in der Steuer nach Gradtagen, auch bei Direktzuordnung und neben einer Einheit außerhalb (#1487)', () => {
  // Gradtage in Promille (hkvDegreeDays): Januar bis Juni 583,04, Juli bis September 56,96, Juli bis Dezember 416,96.
  const heating = (over: Partial<SnapshotCostItem>): SnapshotCostItem => cost({ category: 'Heizung und Warmwasser', heatingTarget: 'heating', heatingPlantId: 'h', ...over })
  const plants = (ids: string[]): Partial<Snapshot> => ({ heatingPlants: [{ id: 'h', energy: 'gas', method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: ids.map((unitId) => ({ unitId, heatedAreaM2: null })) }] as unknown as NonNullable<Snapshot['heatingPlants']> })
  const own = (date: string): SnapshotUnit => unit('A', from(date, 'vermietet', 'eigen'))
  // Direkt A, Kauf 01.07., bis 30.09. selbst: 56,96 von 416,96 Promille der Besitzzeit sind 163,92 €, nicht 768,00 € laut Abrechnung.
  near(split(house([own('2025-10-01'), unit('B')], [tenancy('A', { start: '2025-10-01' }), tenancy('B')], heating({ key: 'direct', directUnitId: 'A' })), ['A', 'B'], { ...BOUGHT, ...plants(['A', 'B']) }), [16392, 103608, 0], 'direkt')
  // Nach Fläche, A bis 30.06. selbst, C ganzjährig außerhalb: 1.200 € / 3 × 58,3 % = 233,22 €, nach Tagen waren es 198,36 €.
  near(split(house([own('2025-07-01'), unit('B'), unit('C', { participates: false })], [tenancy('A', { start: '2025-07-01' }), tenancy('B'), tenancy('C')], heating({})), ['A', 'B', 'C'], plants(['A', 'B', 'C'])), [23322, 96678, 0], 'Fläche')
})

test('Ein Zimmer, das an der Position nicht teilnimmt, zählt in der Steuer wie seine Nutzung; die Abrechnung bleibt (#1488)', () => {
  const units = (z2: Partial<SnapshotUnit>): SnapshotUnit[] => [unit('A'), unit('F'), unit('Z1', { areaM2: 25, parentUnitId: 'F' }), unit('Z2', { areaM2: 25, parentUnitId: 'F', ...z2 })]
  const year = (id: string, unitId: string): Stands => [id, unitId, ['2024-12-31', 0], ['2025-12-31', 50]]
  for (const [key, meters] of [[{ key: 'units' }, []], [{ ...WATER, roomSplit: 'area' }, [year('mA', 'A'), year('mF', 'F')]]] as [Partial<SnapshotCostItem>, Stands[]][]) {
    const item = cost({ ...key, participantUnitIds: ['A', 'Z1'] })
    const own = house(units(OWN), [tenancy('A'), tenancy('Z1')], item, meters)
    near(split(own, []), [30000, 0, 90000], `${item.key}, selbst genutzt`)
    near(split(own, ['A', 'Z1']), [30000, 90000, 0], `${item.key}, selbst genutzt, sonst unentgeltlich`)
    const rented = house(units({}), [tenancy('A'), tenancy('Z1'), tenancy('Z2')], item, meters)
    near(split(rented, ['Z2']), [0, 30000, 90000], `${item.key}, Zimmer unentgeltlich`)
    near(split(rented, ['A', 'Z1', 'Z2']), [0, 120000, 0], `${item.key}, alles unentgeltlich`)
    assert.deepEqual(computeSettlement(snapshotOf(rented, YEAR)).statements.map((x) => x.totalShareCents), [60000, 30000, 0])
  }
})

test('Hinweis zum eigenen Zimmer, das nicht teilnimmt: Er steht nur da, wo sein Teil wirklich als privat zählt (#1600)', () => {
  // F mit Z1 (vermietet) und Z2 (selbst genutzt), S eine eigene Wohnung. Weder Z2 noch S nehmen teil.
  const units = [unit('A'), unit('S', OWN), unit('F'), unit('Z1', { areaM2: 25, parentUnitId: 'F' }), unit('Z2', { ...OWN, areaM2: 25, parentUnitId: 'F' })]
  const year = (id: string, unitId: string | null, to = 50): Stands => [id, unitId, ['2024-12-31', 0], ['2025-12-31', to]]
  const flats = [year('mA', 'A'), year('mF', 'F')]
  const behind: Partial<SnapshotCostItem> = { ...WATER, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [] } }
  const cases: [string, Partial<SnapshotCostItem>, string[], Stands[], number, boolean, boolean][] = [
    ['Verbrauch, Wohnung nimmt teil', WATER, ['A', 'Z1'], flats, 30000, true, false],
    ['Verbrauch, Wohnung nimmt nicht teil', WATER, ['A'], flats, 0, false, false],
    ['Verbrauch hinter dem Hauptzähler', behind, ['A'], [year('H', null, 200), ...flats], 15000, true, false],
    // 40 von 200 m³ misst der Zähler von S, die Wohnung F hat keinen: Privat ist der Verbrauch von S, vom Zimmer weiß niemand etwas.
    ['Verbrauch hinter dem Hauptzähler, nur die eigene Wohnung hat einen Zähler', behind, ['A'], [year('H', null, 200), year('mA', 'A'), year('mS', 'S', 40)], 24000, false, true],
    ['Einheiten, Wohnung nimmt teil', { key: 'units' }, ['A', 'Z1'], [], 30000, true, false],
    ['Einheiten, Wohnung nimmt nicht teil', { key: 'units' }, ['A'], [], 0, false, false],
    ['Fläche', { key: 'area' }, ['A', 'Z1'], [], 0, false, false],
    ['Personen', { key: 'persons' }, ['A', 'Z1'], [], 0, false, false],
  ]
  for (const more of [{}, BOUGHT]) for (const [what, key, participantUnitIds, meters, cents, room, flat] of cases) {
    const s = house(units, [tenancy('A'), tenancy('Z1')], cost({ ...key, participantUnitIds }), meters)
    const item = taxReport({ ...snapshotOf(s, YEAR), ...more }).expenses.items.find((x) => x.costItemId === 'p') ?? assert.fail('Position fehlt')
    const says = (text: string): boolean => item.steps.some((x) => String(x.value).includes(text))
    near([item.privateCents], [cents], what)
    assert.deepEqual([says('Ihr eigenes Zimmer nimmt an dieser Position nicht teil'), says('Ihre eigene Wohnung nimmt an dieser Position nicht teil')], [room, flat], what)
  }
})

test('Vorwegabzug und Kauf im Jahr: Der Hinweis auf eine Wohnung außerhalb steht nur da, wo eine den Anteil ändert (#1601)', () => {
  // L ein leerer Laden mit 48,02 € vorweg, A vier Personen, B zwei bis 20.05., Kauf am 20.03.: Der Laden behält auch in der Besitzzeit seine 48,02 €.
  const more: Partial<Snapshot> = { ownership: { from: '2025-03-20' } }
  const lines = (units: SnapshotUnit[], others: SnapshotTenancy[] = [], end: string | null = '2025-05-20'): string[] => {
    const cheap = [unit('L', { ...SHOP, areaM2: 155 }), unit('A'), unit('B'), ...units].map((u) => ({ ...u, localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }))
    const s = house(cheap, [tenancy('A', { persons: 4 }), tenancy('B', { persons: 2, end }), ...others], cost({ key: 'persons', amountCents: 161440, commercialShare: { mode: 'amount', amountCents: 4802 } }))
    const item = taxReport({ ...snapshotOf(s, YEAR), ...more }).expenses.items.find((x) => x.costItemId === 'p') ?? assert.fail('Position fehlt')
    return item.steps.map((x) => String(x.value))
  }
  const moved = (list: string[]): boolean[] => ['A', 'B'].map((u) => list.some((x) => x.includes('legt auch Kosten einer Wohnung um') && x.includes(`für ${u} zählt`)))
  const none = lines([])
  assert.deepEqual(moved(none), [false, false], 'niemand außerhalb')
  assert.ok(!none.some((x) => x.includes(' € statt ')), none.join('\n'))
  // Ein zweiter Laden ab 01.07. außerhalb nimmt nur dem leeren Laden etwas, nicht den Wohnungen.
  assert.deepEqual(moved(lines([unit('L2', { ...SHOP, ...from('2025-07-01', 'ausgenommen') })], [], null)), [false, false], 'Laden außerhalb')
  // Eine Wohnung ab 01.07. außerhalb trägt ihren Teil nach Fläche, den die Abrechnung A gibt.
  const away = lines([unit('C', from('2025-07-01', 'ausgenommen'))], [tenancy('C')])
  assert.equal(moved(away)[0], true, 'Wohnung außerhalb')
  assert.ok(away.some((x) => x.includes(' € statt ') && x.includes('Anteil a laut Abrechnung')), away.join('\n'))
})

test('Hinweis zum eigenen Zimmer entfällt, wenn die Wohnung an der Position nicht teilnimmt (#1600)', () => {
  // Wasser 1.200 € hinter dem Hauptzähler. Dem Zähler der Wohnung F fehlen die Messwerte ab 01.07.
  // Z2 ist eigen und nimmt nicht teil. Nimmt die Wohnung F gar nicht teil, bleibt privat 0 €, und der Satz
  // zum eigenen Zimmer wäre falsch. Nimmt Zimmer Z1 teil, bleibt der Teil von Z2 privat und der Satz gilt.
  const units = (roomsTakePart: boolean): SnapshotUnit[] => [
    unit('A'),
    unit('F', { participates: false }),
    unit('Z1', { areaM2: 25, parentUnitId: 'F', ...(roomsTakePart ? {} : { participates: false }) }),
    unit('Z2', { areaM2: 25, parentUnitId: 'F', ...OWN }),
  ]
  const gap: Stands = ['mF', 'F', ['2024-12-31', 0], ['2025-06-30', 20]]
  const run = (roomsTakePart: boolean) => house(
    units(roomsTakePart),
    roomsTakePart ? [tenancy('A'), tenancy('Z1')] : [tenancy('A')],
    cost({ ...WATER, participantUnitIds: roomsTakePart ? ['A', 'Z1'] : ['A'] }),
    [yearly('H', null, 100), yearly('mA', 'A', 40), gap],
  )
  const outside = run(false)
  near(split(outside, []), [0, 0, 120000], 'Wohnung nimmt nicht teil')
  assert.doesNotMatch(stepsOf(outside), /Ihr eigenes Zimmer nimmt an dieser Position nicht teil/)
  const beside = run(true)
  near(split(beside, []), [20000, 0, 100000], 'Zimmer Z1 nimmt teil')
  assert.match(stepsOf(beside), /Ihr eigenes Zimmer nimmt an dieser Position nicht teil\. Sein Teil an der Wohnung ist trotzdem privat und hier mitgezählt\./)
})

test('Nach Einheiten, ein Zimmer außerhalb: Es zählt nach Fläche und nicht zusätzlich mit seinem Teil der Wohnung (#1489)', () => {
  const s = (z2: Partial<SnapshotUnit>): SnapshotSource => house([unit('A', { areaM2: 100 }), unit('F'), unit('Z1', { areaM2: 25, parentUnitId: 'F' }), unit('Z2', { areaM2: 25, parentUnitId: 'F', ...z2 })],
    ['A', 'Z1', 'Z2'].map((id) => tenancy(id)), cost({ key: 'units' }))
  near(split(s({ participates: false }), ['A', 'Z1', 'Z2']), [0, 120000, 0], 'ganzjährig')
  near(split(s(from('2025-07-01', 'ausgenommen')), ['A', 'Z1', 'Z2']), [0, 120000, 0], 'ab 01.07.')
})

test('Nach Personen, der Mieter bleibt nach einer Eigennutzung: Seine wirklichen Bewohner zählen, die Summe bleibt die Position', () => {
  // A drei Personen, im Juni selbst genutzt, B eine Person. Personentage: A 453 + 552, im Juni 30 eigene, B 365, zusammen 1.400. Privat 1.200 € × 30/1.400 = 25,71 €
  // (#1588). Die Abrechnung führt A ab 01.07. als Leerstand mit einer Person, dort sind es 34,88 €.
  const a = unit('A', { selfPersons: 1, usageChanges: [{ from: '2025-06-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' }] })
  const s = house([a, unit('B')], [tenancy('A', { persons: 3 }), tenancy('B')], cost({ key: 'persons' }))
  near(split(s, ['A']), [2571, 86143, 31286], 'nur A')
  near(split(s, ['B']), [2571, 31286, 86143], 'nur B')
})

test('Nach Personen mit Vorwegabzug, Mieter nach einer Zeit außerhalb: Mehr Bewohner nehmen dem Laden nichts weg', () => {
  // A drei Personen, im März außerhalb, B eine, L ein Laden mit 50 % vorweg: an jedem Tag die Hälfte, 600 €.
  const s = house([unit('A', { usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2025-03-01', usage: 'ausgenommen' }, { from: '2025-04-01', usage: 'vermietet' }] }), unit('B'), unit('L', SHOP)],
    [tenancy('A', { persons: 3 }), tenancy('B'), tenancy('L')], cost({ key: 'persons', commercialShare: { mode: 'percent', basisPoints: 5000 } }))
  near(split(s, ['L']), [0, 60000, 60000], 'nur der Laden')
  near(split(s, ['A', 'B', 'L']), [0, 120000, 0], 'alle')
})

test('Direktzuordnung: „selbstgenutzt an … Tagen“ steht nur bei einer Wohnung, die selbst genutzt war', () => {
  const s = house([unit('A', from('2025-10-01', 'ausgenommen')), unit('B')], [tenancy('A'), tenancy('B')], cost({ key: 'direct', directUnitId: 'A' }))
  const item = taxReport({ ...snapshotOf(s, YEAR), ownership: { from: '2025-04-01' } }).expenses.items[0] ?? assert.fail('Position fehlt')
  assert.doesNotMatch(item.steps.map((x) => `${x.label} ${x.value}`).join('\n'), /selbstgenutzt an 0 von/)
})

test('Garage ohne Fläche: Ein Anteil von 0 laut Abrechnung ist zugeordnet, nur eine fehlende Angabe steht als nicht aufteilbar', () => {
  const units = [unit('A'), unit('G', { areaM2: 0, localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] })]
  const open = (item: SnapshotCostItem, more: Partial<Snapshot> = {}, meters: Stands[] = []): number | undefined =>
    taxReport({ ...snapshotOf(house(units, [tenancy('A'), tenancy('G', { persons: 0 })], item, meters), YEAR), ...more }).cheapRent?.units.find((u) => u.unitId === 'G')?.unallocated.length
  for (const more of [{}, BOUGHT]) {
    assert.equal(open(cost(), more), 0, 'nach Fläche')
    assert.equal(open(cost({ key: 'persons' }), more), 0, 'nach Personen')
    assert.equal(open(cost(WATER), more, [['zA', 'A', ['2024-12-31', 0], ['2025-12-31', 40]]]), 1, 'ohne Zähler')
  }
})

test('Position im Jahr nach dem Verkauf: Sie wird nach Fläche mit der Quote des letzten Besitzjahrs gekürzt', () => {
  // Verkauft zum 01.01.2025, A 2024 unentgeltlich. Von 1.200 € aus 2025 gehört A die Hälfte: 600 €. Die Abrechnung 2025 sagt nichts über die Besitzzeit.
  const units = [unit('A', { localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }), unit('B')]
  const sold: Partial<Snapshot> = { ownership: { transferMonth: '2025-01' } }
  for (const key of ['area', 'units', 'persons'] as const) {
    const s = house(units, [tenancy('A'), tenancy('B')], cost({ key }))
    const before = taxReport(snapshotOf(s, 2024)).cheapRent?.units ?? assert.fail('Kürzung 2024 fehlt')
    const report = taxReport({ ...snapshotOf(s, YEAR), ...sold }, undefined, { lastOwned: { year: 2024, units: before } })
    const item = report.expenses.items[0] ?? assert.fail('Position fehlt')
    assert.equal(report.cheapRent?.quoteYear, 2024)
    near([item.privateCents, item.gratuitousCents ?? 0, item.deductibleCents], [0, 60000, 60000], key)
  }
})

test('Eine Einheit ohne eingetragene Fläche, zeitweise außerhalb: Nur ihre Tage zählen nach Fläche, die übrige Zeit nicht doppelt (#1467)', () => {
  const away = from('2025-07-01', 'ausgenommen')
  // Nach Fläche: Die Garage hat keine, A und S bleiben immer je die Hälfte.
  near(split(house([unit('A'), unit('S', OWN), unit('G', { areaM2: 0, ...away })], [tenancy('A'), tenancy('G')], cost()), []), [60000, 0, 60000], 'Garage ab 01.07.')
  // Drei gleich große Wohnungen und eine Garage, die nur am 31.12. außerhalb ist: ein Drittel privat.
  near(split(house([unit('A'), unit('S', OWN), unit('B'), unit('G', { areaM2: 0, ...from('2025-12-31', 'ausgenommen') })], ['A', 'B', 'G'].map((id) => tenancy(id)), cost()), []), [40000, 0, 80000], 'Garage am 31.12.')
  // Nach Einheiten, C ohne Fläche: bis 30.06. ein Drittel (198,36 €), danach die Hälfte nach Fläche (302,47 €).
  const units = house([unit('A'), unit('S', OWN), unit('C', { areaM2: 0, ...away })], [tenancy('A'), tenancy('C')], cost({ key: 'units' }))
  near(split(units, []), [50082, 0, 69918], 'nach Einheiten')
  // A und C unentgeltlich: Es bleibt nichts abziehbar.
  near(split(units, ['A', 'C']), [50082, 69918, 0], 'nach Einheiten, unentgeltlich')
})

test('Überschneidende Mietverhältnisse: Kein Tag zählt doppelt, zusammen ist es nie mehr als die Position', () => {
  // Kauf 01.07., zwei Mietverhältnisse in A, eines in B, je das ganze Jahr: Die Abrechnung bucht drei Anteile zu 600 €, zusammen 1.800 €. In der
  // Steuer zählt die Wohnung A einmal, 600 € (#1514).
  const twice = [tenancy('A', { id: 'a1', tenantName: 'a1' }), tenancy('A', { id: 'a2', tenantName: 'a2' }), tenancy('B')]
  near(split(house([unit('A'), unit('B')], twice, cost()), ['A'], BOUGHT), [0, 60000, 60000], 'nur A')
  near(split(house([unit('A'), unit('B')], twice, cost()), ['A', 'B'], BOUGHT), [0, 120000, 0], 'alle')
  // A das ganze Jahr außerhalb: Nach Fläche trägt A die Hälfte, einmal.
  near(split(house([unit('A', AWAY), unit('B')], twice, cost()), ['A']), [0, 60000, 60000], 'A außerhalb')
})

test('Vereinbarte Anteile, Wohnung mit Zimmern als „außerhalb“ eingetragen: Es zählen nur ihre Zimmer (#1453)', () => {
  // A 30 %, S (selbst genutzt) 30 %, zwei Zimmer je 20 %; die Wohnung F selbst trägt nichts.
  const units = [unit('A'), unit('S', OWN), unit('F', AWAY), unit('Z1', { areaM2: 25, parentUnitId: 'F' }), unit('Z2', { areaM2: 25, parentUnitId: 'F' })]
  const s = house(units, ['A', 'Z1', 'Z2'].map((id) => tenancy(id)), cost({ key: 'custom', customShares: { A: 30, S: 30, Z1: 20, Z2: 20 } }))
  near(split(s, ['A', 'Z1', 'Z2']), [36000, 84000, 0], 'alle')
  near(split(s, ['A']), [36000, 36000, 48000], 'nur A')
})

test('Rest des Hauptzählers bleibt beim Vermieter, eine Wohnung ohne Zähler: Ihr Teil ist genau der Rest, nicht ihre Fläche (#1451)', () => {
  // Hauptzähler 100 m³, B 90 m³, A ohne Zähler: 10 m³ sind 120 €, nach Fläche wären es 600 €.
  const meterRest = { referenceMeterId: null, behindMeterIds: null, key: 'landlord' as const, unitIds: null, subMeters: [] }
  near(split(house([unit('A'), unit('B')], [tenancy('A'), tenancy('B')], cost({ ...WATER, meterRest }), [stands('b', 'B', [START, 0], [END, 90]), stands('main', null, [START, 0], [END, 100])]), ['A']), [0, 12000, 108000])
})

// ---------- Sollwerte einer Durchsicht, die sie ohne Blick in den Code hergeleitet hat ----------
// 1.200 €, je 50 m². Laden L mit 40 % vorweg (480 €), 720 € für die Wohnungen.
const FORTY: Partial<SnapshotCostItem> = { commercialShare: { mode: 'percent', basisPoints: 4000 } }
const alarms = (rows: [string, string][]): Partial<Snapshot> => ({ equipment: rows.map(([unitId, installedOn]) => ({ id: `q${unitId}`, unitId, kind: 'smokeAlarm', label: 'x', quantity: 1, installedOn, removedOn: null, ownership: 'owned', responsible: null })) as unknown as NonNullable<Snapshot['equipment']> })

test('Vorwegabzug und eine Wohnung außerhalb: erst die Seiten, dann die Fläche in der Seite', () => {
  const L = unit('L', SHOP)
  for (const key of ['area', 'units', 'persons'] as const) for (const more of [{}, BOUGHT]) {
    const what = `${key} ${JSON.stringify(more)}`
    for (const away of [AWAY, from('2025-09-01', 'ausgenommen')]) {
      const three = house([L, unit('A', away), unit('C', OWN)], [tenancy('L'), tenancy('A')], cost({ ...FORTY, key }))
      near(split(three, ['L'], more), [36000, 48000, 36000], `${what}, nur der Laden`)
      near(split(three, ['A'], more), [36000, 36000, 48000], `${what}, nur A`)
      // Mit einer vierten, vermieteten Wohnung teilen sich drei die 720 €.
      near(split(house([L, unit('A', away), unit('C', OWN), unit('B')], ['L', 'A', 'B'].map((id) => tenancy(id)), cost({ ...FORTY, key })), ['L'], more), [24000, 48000, 48000], `${what}, vier Einheiten`)
    }
    near(split(house([L, unit('M', { ...SHOP, ...AWAY }), unit('B')], ['L', 'M', 'B'].map((id) => tenancy(id)), cost({ ...FORTY, key })), ['L'], more), [0, 24000, 96000], `${what}, zwei Läden, einer außerhalb`)
  }
})

test('Vorwegabzug im Kaufjahr: Der Laden behält seine 40 %, auch wenn sich Personen oder Geräte im Jahr ändern (#1519)', () => {
  const units = [unit('L', SHOP), unit('A'), unit('C', OWN)]
  // Kauf 01.07., ab da wohnen in A drei Personen, in C eine: 720 € im Verhältnis 3 zu 1.
  const people = house(units, [tenancy('L'), tenancy('A', { id: 'a0', end: '2025-06-30' }), tenancy('A', { start: '2025-07-01', persons: 3 })], cost({ ...FORTY, key: 'persons' }))
  near(split(people, ['A'], BOUGHT), [18000, 54000, 48000], 'Personen')
  near(split(people, ['L'], BOUGHT), [18000, 48000, 54000], 'Personen, nur der Laden')
  // Das Gerät in A gibt es erst seit dem 01.07.: In der Besitzzeit hat jede Einheit eines.
  const devices = house(units, [tenancy('L'), tenancy('A')], cost({ ...FORTY, key: 'devices', deviceKind: 'smokeAlarm' }))
  near(split(devices, ['A'], { ...BOUGHT, ...alarms([['L', '2015-01-01'], ['A', '2025-07-01'], ['C', '2015-01-01']]) }), [36000, 36000, 48000], 'Geräte')
})

test('Tage ohne eine einzige Person gehören nach Fläche allen, auch neben einer eigenen Wohnung mit 0 Personen (#1508)', () => {
  // Laden L wird am `date` Wohnung; B vermietet und C selbst genutzt, beide 0 Personen, L eine. Bis dahin teilen B und C 720 €, danach trägt L alles.
  const of = (date: string | null) => split(house([unit('L', { ...SHOP, ...(date === null ? {} : { kindChanges: [{ from: date, kind: 'wohnung' }] }) }), unit('B'), unit('C', { ...OWN, selfPersons: 0 })], [tenancy('L'), { ...tenancy('B'), persons: 0 }], cost({ ...FORTY, key: 'persons' })), [])
  near(of(null), [36000, 0, 84000], 'ohne Umbau')
  // 360 € × 364, 334 und 181 von 365 Tagen
  near(of('2025-12-31'), [35901, 0, 84099], 'Umbau 31.12.')
  near(of('2025-12-01'), [32942, 0, 87058], 'Umbau 01.12.')
  near(of('2025-07-01'), [17852, 0, 102148], 'Umbau 01.07.')
  // Ohne Vorwegabzug, A bis 30.06. eine Person, danach 0: 184 Tage teilen A und C, 1.200 € × 184/365 / 2 = 302,47 €.
  const plain = house([unit('A'), unit('C', { ...OWN, selfPersons: 0 })], [tenancy('A', { end: '2025-06-30' }), { ...tenancy('A'), id: 'a2', start: '2025-07-01', persons: 0 }], cost({ key: 'persons' }))
  near(split(plain, []), [30247, 0, 89753], 'ohne Vorwegabzug')
  // Die Abrechnung bleibt: Dort trägt die eigene Wohnung diese Tage allein (#1421).
  assert.deepEqual(computeSettlement(snapshotOf(plain, YEAR)).landlord.rows[0]?.landlordParts?.map((p) => [p.reason, p.cents]), [['selfUse', 60493]])
})

test('Der nicht umgelegte Rest gehört nach Fläche allen beteiligten Wohnungen (#1509)', () => {
  const [two, own] = [[unit('A'), unit('B')], [unit('A', OWN), unit('B', OWN)]]
  const both = [tenancy('A'), tenancy('B')]
  const shares = cost({ key: 'custom', customShares: { A: 30, B: 30 } })
  for (const more of [{}, BOUGHT]) {
    for (const item of [shares, amounts({ a: 30000, b: 30000 })]) {
      near(split(house(two, both, item), ['A', 'B'], more), [0, 120000, 0], `${item.key}, beide unentgeltlich`)
      near(split(house(two, both, item), ['A'], more), [0, 60000, 60000], `${item.key}, nur A`)
    }
    near(split(house(own, [], shares), [], more), [120000, 0, 0], 'Anteile, beide selbst genutzt')
    near(split(house(own, [], amounts({}, { selfAmounts: { A: 30000, B: 30000 } })), [], more), [120000, 0, 0], 'Beträge, beide selbst genutzt')
  }
  // A 100 m², B 50 m²: 360 € laut Anteil und zwei Drittel von 480 €.
  near(split(house([unit('A', { areaM2: 100 }), unit('B')], both, shares), ['A']), [0, 68000, 52000], 'A doppelt so groß')
  // Die Abrechnung an die Mieter bleibt.
  assert.deepEqual(computeSettlement(snapshotOf(house(two, both, shares), YEAR)).statements.map((x) => x.totalShareCents), [36000, 36000])
})

test('Was erkennbar einer Wohnung gehört, folgt ihrer Nutzung und geht nicht nach Fläche auf alle (#1509)', () => {
  const two = [unit('A'), unit('B')]
  const direct = cost({ key: 'direct', directUnitId: 'A' })
  near(split(house(two, [tenancy('B')], direct), ['A', 'B']), [0, 0, 120000], 'direkt auf die leere A')
  // A steht bis 30.06. leer: 184 von 365 Tagen, 604,93 €.
  near(split(house(two, [tenancy('A', { start: '2025-07-01' }), tenancy('B')], direct), ['A', 'B']), [0, 60493, 59507], 'direkt auf A, ab Juli vermietet')
  near(split(house(two, [tenancy('B')], cost({ key: 'custom', customShares: { A: 60, B: 40 } })), ['A', 'B']), [0, 48000, 72000], 'Anteil der leeren A')
  near(split(house(two, [tenancy('B')], amounts({ b: 30000 })), ['A', 'B']), [0, 30000, 90000], 'offener Betrag der leeren A')
  const meters = (a: Stands[], c: Partial<SnapshotCostItem> = {}) => house(two, [tenancy('A'), tenancy('B')], cost({ ...WATER, ...c }), [stands('H', null, [START, 0], [END, 100]), ...a, stands('mB', 'B', [START, 0], [END, 40])])
  near(split(meters([]), ['A']), [0, 72000, 48000], 'A ohne Zähler: 60 von 100 m³')
  const landlord: Partial<SnapshotCostItem> = { meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [] } }
  // Bleibt der Rest beim Vermieter und fehlt A ein halbes Jahr der Messwert, sind auch diese 30 m³ ihr Verbrauch.
  near(split(meters([stands('mA', 'A', [HALF, 0], [END, 30])], landlord), ['A']), [0, 72000, 48000], 'A mit Lücke, Rest beim Vermieter')
  // Ohne Lücke ist der Rest von 20 m³ Schwund: verteilt nach Verbrauch oder, wenn er beim Vermieter bleibt, nach Fläche, hier je die Hälfte.
  for (const c of [{}, landlord]) near(split(meters([stands('mA', 'A', [START, 0], [END, 40])], c), ['A']), [0, 60000, 60000], `Schwund ${JSON.stringify(c)}`)
})

test('Überschneidende Mietverhältnisse in A nehmen der Nachbarwohnung nichts, nach Personen zählen beide (#1514)', () => {
  // a bis 31.07., a2 ab 01.07., je 50 m²: A hat im Juli nicht mehr Fläche.
  const held = [tenancy('A', { end: '2025-07-31' }), tenancy('A', { id: 'a2', tenantName: 'a2', start: '2025-07-01' }), tenancy('B')]
  const of = (over: Partial<SnapshotCostItem>, units: SnapshotUnit[] = [], more: Partial<Snapshot> = {}) => split(house([unit('A'), unit('B'), ...units], [...held, ...units.map((u) => tenancy(u.id))], cost(over)), ['A'], more)
  for (const more of [{}, BOUGHT, { ownership: { from: '2025-07-15' } }]) {
    for (const over of [{}, { key: 'units' }, { key: 'custom', customShares: { A: 50, B: 50 } }] as Partial<SnapshotCostItem>[]) near(of(over, [], more), [0, 60000, 60000], `${over.key ?? 'area'} ${JSON.stringify(more)}`)
    near(of(FORTY, [unit('L', SHOP)], more), [0, 36000, 84000], `Vorwegabzug ${JSON.stringify(more)}`)
  }
  // Personentage 212 + 184 gegen 365
  near(of({ key: 'persons' }), [0, 62444, 57556], 'Personen')
  const s = snapshotOf(house([unit('A'), unit('B')], held, cost()), YEAR)
  assert.deepEqual(computeSettlement(s).statements.map((x) => x.totalShareCents), [34849, 30247, 60000], 'die Abrechnung bleibt')
})

test('Rechenweg und Karte nennen den Rest, die Überschneidung, vereinbarte Anteile und die Quote als Jahresmittel', () => {
  const rent = (cents: number) => [{ from: '2010-01', monthlyCents: cents, source: 'Mietspiegel', sourceDate: '2024-01-01' }]
  const reportOf = (item: SnapshotCostItem, tenancies: SnapshotTenancy[], units: SnapshotUnit[], more: Partial<Snapshot> = {}) => {
    const r = taxReport({ ...snapshotOf(house(units, tenancies, item), YEAR), ...more })
    return { steps: (r.expenses.items[0]?.steps ?? []).map((x) => x.value).join('\n'), notes: (r.cheapRent?.units ?? []).flatMap((u) => u.notes ?? []).join('\n') }
  }
  const [A, B] = [unit('A', { localRents: rent(1e12) }), unit('B')]
  const rest = reportOf(cost({ key: 'custom', customShares: { A: 30, B: 30 } }), [tenancy('A'), tenancy('B')], [A, B])
  assert.match(rest.steps, /240,00 € Anteil a am nicht umgelegten Rest, nach Wohnfläche und Tagen, × 100 % = 240,00 €/)
  assert.match(rest.notes, /keiner Wohnung zugeordnet/)
  assert.match(reportOf(cost({ key: 'custom', customShares: { A: 30, B: 30 } }), [tenancy('A')], [A, unit('B', OWN)]).steps, /Auf Ihre eigene Wohnung entfallen 240,00 €, sie sind privat/)
  const twice = reportOf(cost(), [tenancy('A', { end: '2025-07-31' }), tenancy('A', { id: 'a2', tenantName: 'a2', start: '2025-07-01' }), tenancy('B')], [A, B])
  assert.match(twice.notes, /überschneiden sich/)
  // Der Hinweis nennt denselben Maßstab wie die Zeile darunter.
  assert.match(reportOf(cost({ key: 'custom', customShares: { A: 40, S: 30, B: 30 } }), [tenancy('A'), tenancy('B')], [unit('A', AWAY), unit('S', OWN), B]).steps, /für die Steuer geht zuerst deren Teil ab\. .*\nEinheiten außerhalb nach vereinbartem Anteil, der Rest im Verhältnis/)
  // Eine eigene Wohnung nennt der Hinweis nur, wenn es eine gibt.
  const aside = (more: SnapshotUnit[]) => reportOf(cost({ key: 'units' }), [tenancy('A'), tenancy('B')], [unit('A', AWAY), B, ...more]).steps
  assert.match(aside([unit('S', OWN)]), /Den Rest teilen die übrigen, auch Ihre eigene Wohnung, im Verhältnis der Abrechnung/)
  assert.match(aside([]), /Den Rest teilen die übrigen im Verhältnis der Abrechnung/)
  // Miete 350 €, ab Juli 650 €, ortsüblich 1.000 €: im Mittel über 50 %, im ersten Halbjahr darunter. Eine übliche Erhöhung bekommt keinen Satz.
  const paid = (first: number, then: number, more: Partial<Snapshot> = {}) => reportOf(cost(), [tenancy('A', { baseRents: [{ from: '2010-01', monthlyCents: first }, { from: '2025-07', monthlyCents: then }] }), tenancy('B')], [unit('A', { localRents: rent(100000) }), B], more)
  assert.match(paid(35000, 65000).notes, /Die Quote ist der Durchschnitt der vermieteten Zeit im Jahr, /)
  assert.match(paid(20000, 30000).steps, /Die Quote ist der Durchschnitt der vermieteten Zeit im Jahr, /)
  assert.doesNotMatch(paid(90000, 95000).notes, /Durchschnitt/)
  assert.match(paid(35000, 65000, { ownership: { from: '2025-04-01' } }).notes, /Die Quote ist der Durchschnitt der vermieteten Zeit in Ihrer Besitzzeit, /)
  // Ein Einzelbetrag für die eigene Wohnung bleibt im Kaufjahr ganz privat; der Rechenweg sagt, was er meint, und nur dort.
  const own = (more: Partial<Snapshot>) => reportOf(cost({ key: 'amounts', tenancyAmounts: { a: 80000 }, selfAmounts: { S: 40000 } }), [tenancy('A')], [unit('A'), unit('S', OWN)], more).steps
  assert.match(own(BOUGHT), /soll deshalb nur Ihre eigene Besitzzeit meinen\.\n400,00\s€/)
  assert.doesNotMatch(own({}), /Besitzzeit/)
})

test('Neben einer Wohnung außerhalb zählt eine eigene Wohnung so viel wie eine unentgeltlich vermietete', () => {
  // Miteigentumsanteile A 100, B 100, C 800, A ab 01.07. außerhalb. Bis 30.06. C 8/10 von 595,07 € = 476,05 €. Danach (604,93 €) A nach Fläche ein
  // Drittel, von den übrigen 403,29 € C 8/9 = 358,48 €. Zusammen 834,53 €.
  const mea = { key: 'external' as const, externalBasis: { measure: 'mea' as const, total: 1000, totalCents: 1000000 } }
  const s = (c: Partial<SnapshotUnit>) => house([unit('A', { mea: 100, ...from('2025-07-01', 'ausgenommen') }), unit('B', { mea: 100 }), unit('C', { mea: 800, ...c })], ['A', 'B', ...(c.selfUsed ? [] : ['C'])].map((id) => tenancy(id)), cost(mea))
  near(split(s(OWN), []), [83453, 0, 36547], 'C selbst genutzt')
  near(split(s({}), ['C']), [0, 83453, 36547], 'C unentgeltlich')
  // Nach Personen, A das ganze Jahr außerhalb (400 €), B eine, C drei Personen: 800 × 3/4 = 600 €.
  const p = (c: Partial<SnapshotUnit>) => house([unit('A', AWAY), unit('B'), unit('C', c)], [tenancy('A'), tenancy('B'), ...(c.selfUsed ? [] : [tenancy('C', { persons: 3 })])], cost({ key: 'persons' }))
  near(split(p({ ...OWN, selfPersons: 3 }), []), [60000, 0, 60000], 'Personen, selbst genutzt')
  near(split(p({}), ['C']), [0, 60000, 60000], 'Personen, unentgeltlich')
  // Ohne Fläche der eigenen Wohnung gilt der Schlüssel trotzdem, mit Hinweis. A trägt dann die Hälfte (600 €), C 600 × 3/4 = 450 €.
  const bare = p({ ...OWN, selfPersons: 3, areaM2: 0 })
  near(split(bare, []), [45000, 0, 75000], 'ohne Fläche')
  assert.match(taxReport(snapshotOf(bare, YEAR)).expenses.items[0]?.steps.map((x) => x.value).join('\n') ?? '', /Für C ist keine Fläche hinterlegt/)
})

test('Rest des Hauptzählers bleibt beim Vermieter, der eigenen Wohnung fehlt der Messwert: Der Rest ist ihr Verbrauch und ganz privat (#1451)', () => {
  // Hauptzähler 100 m³ (12 € je m³), B 60 m³, S ohne Zähler: 40 m³ sind 480 €. Unentgeltlich vermietet wäre es derselbe Betrag.
  const s = (own: boolean) => house([unit('S', own ? OWN : {}), unit('B')], [tenancy('B'), ...(own ? [] : [tenancy('S')])], cost({ ...WATER, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [] } }),
    [stands('H', null, [START, 0], [END, 100]), stands('mB', 'B', [START, 0], [END, 60])])
  near(split(s(true), []), [48000, 0, 72000], 'selbst genutzt')
  near(split(s(false), ['S']), [0, 48000, 72000], 'unentgeltlich')
})

test('Vorwegabzug mit Umbau zum Laden am 01.10.: Jede Zeit teilt nach den Seiten, die in ihr gelten (#1494)', () => {
  // 40 % vorweg. S ist immer Laden, U ab 01.10., B Wohnung. 273 Tage bis zum Umbau, 92 danach.
  const converted = unit('U', { kind: 'wohnung', kindChanges: [{ from: '2025-10-01', kind: 'gewerbe' }] })
  const share = { commercialShare: { mode: 'percent' as const, basisPoints: 4000 } }
  // C das ganze Jahr außerhalb, nach Einheiten: Von den 720 € der Wohnseite geht vor dem Umbau je Tag ein Drittel an C, danach
  // geht die Hälfte an C, zusammen 270,25 €. Die übrigen 449,75 € teilen B mit 365 und U mit 273 Tagen: B 449,75 € × 365/638 = 257,30 €.
  const beside = house([unit('S', SHOP), converted, unit('B'), unit('C', { participates: false })], ['S', 'U', 'B', 'C'].map((id) => tenancy(id)), cost({ key: 'units', ...share }))
  near(split(beside, ['B']), [0, 25730, 94270], 'neben C')
  // Niemand hat Personen, also nach Fläche in jeder Seite: B 360 € × 273/365 + 720 € × 92/365 = 450,74 €.
  const nobody = house([unit('S', SHOP), converted, unit('B')], ['S', 'U', 'B'].map((id) => tenancy(id, { persons: 0 })), cost({ key: 'persons', ...share }))
  near(split(nobody, ['B']), [0, 45074, 74926], 'ohne Personen')
  near(split(nobody, ['B'], BOUGHT), [0, 54000, 66000], 'ohne Personen, Kauf')
  // Kein Gerät im ganzen Haus: Den Teil der Wohnseite verteilt die Abrechnung nicht, die Anlage V rechnet ihn nach Fläche, Tag für Tag. Die eigene Wohnung E wie eben B.
  const none = house([unit('S', SHOP), converted, unit('E', OWN)], ['S', 'U'].map((id) => tenancy(id)), cost({ key: 'devices', deviceKind: 'smokeAlarm', ...share }))
  near(split(none, []), [45074, 0, 74926], 'ohne Gerät')
  // Den Vorwegabzug verteilt die Abrechnung auch dann, nach Fläche und Ladentagen: S 480 € × 365/(365 + 92) = 383,37 € (ohne Kauf folgt die Anlage V ihr, #1528).
  near(split(none, ['S']), [45074, 38337, 36589], 'ohne Gerät, Laden')
})

test('Überschneidung: Ein einzelner gemeinsamer Tag zählt einmal, in Zimmern nach Personen zählen beide Mietverhältnisse (#1514)', () => {
  // Der alte Mieter endet am 30.06., der neue beginnt am selben Tag: A trägt trotzdem genau die Hälfte.
  const day = house([unit('A'), unit('B')], [tenancy('A', { end: '2025-06-30' }), tenancy('A', { id: 'a2', tenantName: 'a2', start: '2025-06-30' }), tenancy('B')], cost())
  near(split(day, ['A']), [0, 60000, 60000], 'ein Tag')
  // Die Wohnung W misst 40 von 100 m³, 480 €. In Z1 wohnt ab 01.07. (184 Tage) ein zweiter Mieter: 365 + 184 von 914 Personentagen, 288,32 €.
  const rooms = { ...house([unit('B'), unit('W', { participates: false }), unit('Z1', { areaM2: 25, parentUnitId: 'W' }), unit('Z2', { areaM2: 25, parentUnitId: 'W' })],
    [tenancy('B'), tenancy('Z1'), tenancy('Z1', { id: 'z1b', tenantName: 'z1b', start: '2025-07-01' }), tenancy('Z2')], cost({ ...WATER, roomSplit: 'persons' }),
    [['mB', 'B', ['2024-12-31', 0], ['2025-12-31', 60]], ['mW', 'W', ['2024-12-31', 0], ['2025-12-31', 40]]]) }
  near(split(rooms, ['Z1']), [0, 28832, 91168], 'Zimmer')
})

test('Zwei eigene Wohnungen, ab 01.07. hat niemand Personen: Mit einer 0 bei beiden zählt die Fläche, fehlt eine Angabe, ist die Zeit privat (#1424, #1508)', () => {
  // A hat bis 30.06. eine Person und trägt 1.200 € × 181/365 = 595,07 €. Danach 604,93 €: zu dritt nach Fläche, je 201,64 €.
  const a = tenancy('A', { personHistory: [{ from: '2010-01-01', persons: 1 }, { from: '2025-07-01', persons: 0 }] })
  const own = (id: string, persons?: number) => unit(id, { participates: false, selfUsed: true, ...(persons === undefined ? {} : { selfPersons: persons }) })
  const of = (second?: number) => split(house([unit('A'), own('S1', 0), own('S2', second)], [a], cost({ key: 'persons' })), ['A'])
  near(of(0), [40329, 79671, 0], 'beide mit 0')
  // Ohne Angabe für S2 kann niemand sagen, dass dort keiner wohnt: Die ganze Zeit bleibt Eigenanteil.
  near(of(), [60493, 59507, 0], 'S2 ohne Angabe')
})

test('Vorwegabzug und Umbau, zeitweise trägt auf einer Seite niemand etwas: Privat ist, was die Abrechnung als Eigenanteil zeigt, auch im Kaufjahr (#1591)', () => {
  // E selbst genutzt, bis 30.11. Laden, dann Wohnung; B bis 30.06. Laden, dann Wohnung mit einem Mieter ohne Personen. Nach Personen, 40 % vorweg.
  // Vorweg 480 € × 334/515 = 311,30 €; vom Rest liegen die 720 € auf den 184 Tagen ab 01.07., E 31: 121,30 €. Bisher 729,49 €.
  const change = (day: string) => ({ kind: 'gewerbe' as const, kindChanges: [{ from: day, kind: 'wohnung' as const }] })
  const s = house([unit('E', { ...OWN, ...change('2025-12-01') }), unit('B', change('2025-07-01'))],
    [tenancy('B', { personHistory: [{ from: '2010-01-01', persons: 1 }, { from: '2025-07-01', persons: 0 }] })], cost({ key: 'persons', commercialShare: { mode: 'percent', basisPoints: 4000 } }))
  near(split(s, []), [43260, 0, 76740], 'ohne Kauf')
  near(split(s, [], { ownership: { from: '2025-01-01' } }), [43260, 0, 76740], 'Kauf am 01.01.')
  // Kauf am 02.01.: vorweg 480 € × 333/334 = 478,56 €, E 333 von 513, 310,64 €; Rest 720 €, E 121,30 €; auf 1.200 € gerechnet 432,46 €.
  near(split(s, [], { ownership: { from: '2025-01-02' } }), [43246, 0, 76754], 'Kauf am 02.01.')
  // E mit 0 Personen, Umbau am 01.07., L mit einer Person, Umbau am 01.12.: Vom 01.07. bis 30.11. trägt auf der Seite der Wohnungen niemand Personen, und E ist dort
  // allein, 720 € × 153/184 = 598,70 € privat, dazu vorweg 480 € × 181/515 = 168,70 €. Kauf am 01.07.: vorweg nur 480 € × 153/184 = 399,13 €
  // von L, zusammen 1.119,13 €, auf 1.200 € gerechnet 641,96 €. Bisher dort 323,62 €. Kauf am 02.01.: 767,53 €.
  const zero = house([unit('E', { ...OWN, selfPersons: 0, ...change('2025-07-01') }), unit('L', change('2025-12-01'))], [tenancy('L')], cost({ key: 'persons', commercialShare: { mode: 'percent', basisPoints: 4000 } }))
  near(split(zero, []), [76739, 0, 43261], 'E mit 0 Personen, ohne Kauf')
  near(split(zero, [], { ownership: { from: '2025-01-02' } }), [76753, 0, 43247], 'E mit 0 Personen, Kauf am 02.01.')
  near(split(zero, [], BOUGHT), [64196, 0, 55804], 'E mit 0 Personen, Kauf am 01.07.')
  // Kauf am 16.12., 16 Tage. E ab 19.08. Wohnung, ohne Angabe oder mit 0; V leer, erst am 30.12. Wohnung; B Laden. Rest 720 €: 14 Tage E allein, 630 €
  // privat, 2 Tage zählt die leere Wohnung V, 90 € Leerstand. Bisher 40,98 €. Fehlt die Angabe von E, ist die ganze Seite der Wohnungen privat (#1590).
  for (const [selfPersons, want] of [[0, 63000], [undefined, 72000]] as const) {
    const late = house([unit('E', { participates: false, selfUsed: true, ...(selfPersons === undefined ? {} : { selfPersons }), ...change('2025-08-19') }), unit('B', SHOP), unit('V', change('2025-12-30'))],
      [tenancy('B', { persons: 0, personHistory: [{ from: '2010-01-01', persons: 0 }] })], cost({ key: 'persons', commercialShare: { mode: 'percent', basisPoints: 4000 } }))
    const got = split(late, [], { ownership: { from: '2025-12-16' } })
    near([got[0] ?? 0], [want], `Kauf am 16.12., Personenzahl ${selfPersons}`)
  }
})

test('Vorwegabzug, der Laden wird am 01.02. zur Wohnung: Auch im Kaufjahr liegt der Vorwegabzug auf den Tagen als Laden, wie in der Abrechnung (#1528)', () => {
  const rebuilt = { kind: 'gewerbe' as const, kindChanges: [{ from: '2025-02-01', kind: 'wohnung' as const }] }
  const percent = { commercialShare: { mode: 'percent' as const, basisPoints: 4000 } }
  const s = house([unit('E', OWN), unit('B'), unit('L', rebuilt)], ['B', 'L'].map((id) => tenancy(id)), cost(percent))
  // Die Abrechnung legt die 480 € ganz auf die 31 Tage als Laden; L zahlt sie. 720 € teilen E und B mit je 365 Tagen und L mit 334: 720 € × 365/1064 = 246,99 €.
  near(split(s, ['B']), [24699, 24699, 70602], 'ohne Kauf')
  // Kauf 02.01.: Eine Wohnung gibt es an allen 364 Tagen, 720 €, den Laden an 30 von 31, 464,52 €. E 720 € × 364/1062 = 246,78 €, auf 1.200 € gerechnet 250,00 €.
  near(split(s, ['B'], { ownership: { from: '2025-01-02' } }), [25000, 25000, 70000], 'Kauf am 02.01.')
  // Ab 01.02. gibt es keinen Laden mehr: je ein Drittel.
  near(split(s, ['B'], { ownership: { from: '2025-02-01' } }), [40000, 40000, 40000], 'Kauf nach dem Umbau')
  // Der umgebaute Laden selbst genutzt: Tag für Tag gerechnet wären nur 406,60 € privat. Kauf am 02.01.: 464,52 € + 720 € × 334/1062, auf 1.200 € gerechnet 699,99 €.
  const own = house([unit('E', { ...OWN, ...rebuilt }), unit('B'), unit('C')], ['B', 'C'].map((id) => tenancy(id)), cost(percent))
  near(split(own, []), [70602, 0, 49398], 'eigener Laden')
  near(split(own, [], { ownership: { from: '2025-01-02' } }), [69999, 0, 50001], 'eigener Laden, Kauf am 02.01.')
  // S immer Laden, U ab 01.10.: 480 € nach Ladentagen, S 365 von 457; ab dem 02.01. 364 von 456.
  const two = house([unit('S', SHOP), unit('U', { kind: 'wohnung', kindChanges: [{ from: '2025-10-01', kind: 'gewerbe' }] }), unit('B')], ['S', 'U', 'B'].map((id) => tenancy(id)), cost(percent))
  near(split(two, ['S']), [0, 38337, 81663], 'zwei Läden')
  near(split(two, ['S'], { ownership: { from: '2025-01-02' } }), [0, 38316, 81684], 'zwei Läden, Kauf am 02.01.')
  // Eine leere Garage (1 m²): Ob sie am 31.12. noch zur Abrechnung gehört, ändert nichts. Bis dahin E 718,03 € × 18.200/53.414 = 244,66 €, an dem Tag ein Drittel von
  // 1,96 €. Ist sie das ganze Jahr außerhalb und der Laden der eigene: Von den 720 € gehen 720 € × (31/101 + 334/151)/365 = 4,97 € an sie, den Rest teilen
  // B, C und ab dem Umbau E wie in der Abrechnung nach Tagen: 480 € + 715,03 € × 334/1064 = 704,46 €.
  const garage = (usageChanges: SnapshotUnit['usageChanges']) => house([unit('E', OWN), unit('B'), unit('L', rebuilt), unit('G', { areaM2: 1, ...(usageChanges ? { usageChanges } : {}) })], ['B', 'L'].map((id) => tenancy(id)), cost(percent))
  near(split(garage(undefined), []), [24531, 0, 95469], 'Garage dabei')
  near(split(garage(from('2025-12-31', 'ausgenommen').usageChanges), []), [24531, 0, 95469], 'Garage einen Tag außerhalb')
  const away = house([...own.units, unit('G', { areaM2: 1, participates: false })], own.tenancies, cost(percent))
  near(split(away, []), [70446, 0, 49554], 'eigener Laden, Garage das ganze Jahr außerhalb')
  assert.match(stepsOf(s, { ownership: { from: '2025-01-02' } }), /gleichmäßig auf den Tagen des Jahres mit einer Gewerbeeinheit.*Gibt es eine Seite an jedem dieser Tage, trägt sie ihren vollen Betrag/)
  assert.doesNotMatch(stepsOf(s), /gleichmäßig auf den Tagen/)
})

test('Vorwegabzug mit Umbau, eine Garage das ganze Jahr außerhalb: Den Rest jeder Seite teilen ihre Einheiten wie in der Abrechnung, nicht je Zeit (#1528)', () => {
  const percent = { commercialShare: { mode: 'percent' as const, basisPoints: 4000 } }
  const half = { kind: 'gewerbe' as const, kindChanges: [{ from: '2025-07-01', kind: 'wohnung' as const }] }
  const withGarage = (areaM2: number | null, list: SnapshotUnit[], tenants: string[]) => house([...list, ...(areaM2 === null ? [] : [unit('G', { areaM2, participates: false })])], tenants.map((id) => tenancy(id)), cost(percent))
  // Eigener Laden E bis 30.06., danach eigene Wohnung, B vermietet: 480 € und von 720 € 184 der 549 Wohnungstage, 241,31 €. Mit 1 m² Garage gehen vorher
  // 720 € × (181/51 + 184/101)/365 = 10,59 € an sie: 480 € + 709,41 € × 184/549 = 717,76 €.
  const own = [unit('E', { ...OWN, ...half }), unit('B')]
  near(split(withGarage(null, own, ['B']), []), [72131, 0, 47869], 'ohne Garage')
  near(split(withGarage(0.01, own, ['B']), []), [72127, 0, 47873], 'Garage 0,01 m²')
  near(split(withGarage(1, own, ['B']), []), [71776, 0, 48224], 'Garage 1 m²')
  // E eigene Wohnung, L der Laden: 720 € × 365/549 = 478,69 €.
  const flat = [unit('E', OWN), unit('L', half)]
  near(split(withGarage(null, flat, ['L']), []), [47869, 0, 72131], 'eigene Wohnung, ohne Garage')
  near(split(withGarage(0.01, flat, ['L']), []), [47864, 0, 72136], 'eigene Wohnung, Garage 0,01 m²')
  // Der Laden ist bis 30.06. vermietet, danach die eigene Wohnung: 720 € × 184/549 = 241,31 €. Dass am selben Tag die Eigennutzung beginnt, ändert nichts.
  const moved = [unit('E', { ...half, ...from('2025-07-01', 'eigen') }), unit('B')]
  near(split(withGarage(null, moved, ['E', 'B']), []), [24131, 0, 95869], 'erst vermietet, ohne Garage')
  near(split(withGarage(0.01, moved, ['E', 'B']), []), [24129, 0, 95871], 'erst vermietet, Garage 0,01 m²')
  // Dazu wechselt, wer außerhalb ist: E 70 m² eigener Laden, ab 01.07. eigene Wohnung, B 50 m², G 40 m² ganzjährig und X 1 m² (leer) ab 30.12. außerhalb. Je Tag 720/365 €.
  // Bis 29.12. gehen 720/365 € × (181 × 40/91 + 182 × 40/161) = 246,14 € an G. Von den übrigen 469,92 € trägt E 70 × 182 von 70 × 182 + 51 × 363 m²-Tagen, 191,56 €.
  // An den letzten beiden Tagen trägt E 70/161 von 3,95 €, 1,72 €. Mit den 480 € des Ladens 673,27 €.
  const changing = [unit('E', { ...OWN, ...half, areaM2: 70 }), unit('B'), unit('X', { areaM2: 1, ...from('2025-12-30', 'ausgenommen') })]
  near(split(withGarage(40, changing, ['B']), []), [67327, 0, 52673], 'Umbau, und wechselnde Einheiten außerhalb')
})

test('Vorwegabzug, Umbau und Kauf oder Verkauf: Gibt es in der Besitzzeit an jedem Tag beide Seiten, trägt jede genau ihren Betrag (#1528)', () => {
  const percent = { commercialShare: { mode: 'percent' as const, basisPoints: 4000 } }
  const kinds = (day: string, before: 'gewerbe' | 'wohnung'): Partial<SnapshotUnit> => ({ kind: before, kindChanges: [{ from: day, kind: before === 'gewerbe' ? 'wohnung' : 'gewerbe' }] })
  const three = (l: Partial<SnapshotUnit>): SnapshotSource => house([unit('E', OWN), unit('B'), unit('L', l)], ['B', 'L'].map((id) => tenancy(id)), cost(percent))
  // Besitzzeit Januar, L ist an jedem Tag Laden: 480 € für L, die 720 € teilen E und B.
  near(split(three(kinds('2025-02-01', 'gewerbe')), [], { ownership: { transferMonth: '2025-02' } }), [36000, 0, 84000], 'Verkauf, Besitzzeit Januar')
  // Bis Ende Februar: Laden 480 €, Wohnungen 720 €, E 59 von 146 Wohnungstagen, 290,96 €.
  near(split(three(kinds('2025-02-01', 'gewerbe')), [], { ownership: { transferMonth: '2025-03' } }), [29096, 0, 90904], 'Verkauf, Besitzzeit bis Ende Februar')
  const late = three(kinds('2025-12-01', 'wohnung'))
  near(split(late, [], { ownership: { from: '2025-12-01' } }), [36000, 0, 84000], 'Laden ab 01.12., Kauf am 01.12.')
  near(split(late, [], { ownership: { from: '2025-12-02' } }), [36000, 0, 84000], 'Laden ab 01.12., Kauf am 02.12.')
  const free = house([unit('E'), unit('B'), unit('L', kinds('2025-12-01', 'wohnung'))], ['E', 'B', 'L'].map((id) => tenancy(id)), cost(percent))
  near(split(free, ['E'], { ownership: { from: '2025-12-01' } }), [0, 36000, 84000], 'dasselbe unentgeltlich')
  const single = house([unit('E', { ...OWN, ...SHOP }), unit('B', kinds('2025-12-01', 'gewerbe'))], [tenancy('B')], cost(percent))
  near(split(single, [], { ownership: { from: '2025-12-01' } }), [48000, 0, 72000], 'eigener Laden, einzige Wohnung ab 01.12.')
  // Der Rechenweg sagt es auch neben einer Einheit außerhalb, und wenn es in der Besitzzeit keinen Laden mehr gibt.
  const own = house([unit('E', { ...OWN, ...kinds('2025-02-01', 'gewerbe') }), unit('B'), unit('C'), unit('G', { areaM2: 1, participates: false })], ['B', 'C'].map((id) => tenancy(id)), cost(percent))
  const inside = { ...own, units: own.units.slice(0, 3) }
  assert.match(stepsOf(own), /gleichmäßig auf den Tagen des Jahres mit einer Gewerbeeinheit/)
  assert.match(stepsOf(inside, BOUGHT), /keine Gewerbeeinheit: Der Vorwegabzug entfällt hier/)
  assert.match(stepsOf(own, BOUGHT), /keine Gewerbeeinheit: Der Vorwegabzug entfällt hier/)
  near(split(inside, [], BOUGHT), [40000, 0, 80000], 'nach dem Umbau gekauft')
})

test('Vorwegabzug von 0 oder 100 %, und in der Besitzzeit gibt es nur die Seite ohne Betrag: Sie trägt die ganze Position (#1528)', () => {
  // E selbst genutzt, L unentgeltlich, B vermietet, je 50 m², Kauf am 01.02. Eine Seite allein trägt die ganzen 1.200 €, nach Fläche je Einheit ein Drittel: 400 €.
  const s = (basisPoints: number, change: (id: string) => Partial<SnapshotUnit>): SnapshotSource =>
    house([unit('E', { ...OWN, ...change('E') }), unit('L', change('L')), unit('B', change('B'))], ['L', 'B'].map((id) => tenancy(id)), cost({ commercialShare: { mode: 'percent', basisPoints } }))
  const FEBRUARY: Partial<Snapshot> = { ownership: { from: '2025-02-01' } }
  // 100 % liegen auf dem Laden L, den es nur bis 31.01. gibt. Danach sind alle drei Wohnungen, deren Seite 0 € hat.
  const homes = (id: string): Partial<SnapshotUnit> => (id === 'L' ? { ...SHOP, kindChanges: [{ from: '2025-02-01', kind: 'wohnung' }] } : {})
  // 0 % für das Gewerbe: Ab 01.02. sind alle drei Läden, und deren Seite hat 0 €.
  const shops = (): Partial<SnapshotUnit> => ({ kindChanges: [{ from: '2025-02-01', kind: 'gewerbe' }] })
  for (const [what, basisPoints, change] of [['nur Wohnungen', 10000, homes], ['nur Läden', 0, shops]] as const) {
    near(split(s(basisPoints, change), ['L'], FEBRUARY), [40000, 40000, 40000], `${what}, ${basisPoints / 100} %`)
    // Mit einem Anteil dazwischen ist es dieselbe Verteilung.
    near(split(s(4000, change), ['L'], FEBRUARY), [40000, 40000, 40000], `${what}, 40 %`)
  }
  assert.match(stepsOf(s(10000, homes), FEBRUARY), /keine Gewerbeeinheit: Der Vorwegabzug entfällt hier/)
  assert.match(stepsOf(s(0, shops), FEBRUARY), /nur Gewerbeeinheiten: Der ganze Betrag verteilt sich auf sie/)
})

test('Nach Personen mit Vorwegabzug und Umbau, der eigenen Wohnung fehlt die Personenzahl, niemand außerhalb: Ihre Seite ist privat, der Laden wird gekürzt (#1585)', () => {
  // 720 € der Wohnseite sind privat (#1424), die 480 € trägt L, unentgeltlich. Nichts ist abziehbar.
  const people = (day: string, before: 'gewerbe' | 'wohnung', area = 100, more: string[] = []): SnapshotSource => {
    const l = unit('L', { areaM2: 100, kind: before, kindChanges: [{ from: day, kind: before === 'gewerbe' ? 'wohnung' : 'gewerbe' }] })
    return house([unit('E', { participates: false, selfUsed: true, areaM2: 100 }), l, ...['B', ...more].map((id) => unit(id, { areaM2: area }))], ['L', 'B', ...more].map((id) => tenancy(id, { persons: 0 })),
      cost({ key: 'persons', commercialShare: { mode: 'percent', basisPoints: 4000 } }))
  }
  near(split(people('2025-07-01', 'gewerbe'), ['L']), [72000, 48000, 0], 'Laden bis 30.06.')
  near(split(people('2025-02-01', 'gewerbe'), ['L']), [72000, 48000, 0], 'Laden bis 31.01.')
  near(split(people('2025-07-01', 'gewerbe', 300, ['C']), ['L']), [72000, 48000, 0], 'mit C')
  near(split(people('2025-07-01', 'wohnung'), ['L']), [72000, 48000, 0], 'Laden ab 01.07.')
})

test('Rechenweg: Gemessener Verbrauch heißt nicht Anteil an einer Zeit ohne Messung (#1589)', () => {
  // A 30 m³, B 90 m³, dazu 80 m³ Rest nach Personen, und niemand hat Personen: Der Rest geht je zur Hälfte. A 180 € gemessen und 240 € vom Rest.
  const s = house([unit('A'), unit('B')], ['A', 'B'].map((id) => tenancy(id, { persons: 0 })), cost({ ...WATER, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'persons', unitIds: null, subMeters: [] } }),
    [yearly('H', null, 200), yearly('a', 'A', 30), yearly('b', 'B', 90)])
  near(split(s, ['A', 'B']), [0, 120000, 0], 'Beträge')
  const cheap = { ...s, units: s.units.map((u) => ({ ...u, localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] })) }
  const text = stepsOf(cheap)
  assert.match(text, /180,00\s€ Anteil a laut Abrechnung/)
  assert.match(text, /240,00\s€ Anteil a an der Zeit, in der der Schlüssel für niemanden etwas misst/)
  assert.doesNotMatch(text, /420,00\s€ (statt|Anteil)/)
})

test('Nach Personen, alle Mieter mit 0 Personen, der eigenen Wohnung fehlt die Personenzahl, eine Einheit außerhalb: Was nicht ihr gehört, ist privat (#1585)', () => {
  // 180 €, A und E je 60 m², C 40 m² außerhalb: C nach Fläche ein Viertel, 45 €. Die übrigen 135 € sind privat, solange die Angabe für E fehlt (#1424).
  const ask = { participates: false, selfUsed: true, areaM2: 60 }
  const people = (own: Partial<SnapshotUnit>, c: Partial<SnapshotUnit> = AWAY, over: Partial<SnapshotCostItem> = {}, more: SnapshotUnit[] = []): SnapshotSource =>
    house([unit('A', { areaM2: 60 }), unit('E', { ...ask, ...own }), unit('C', { areaM2: 40, ...c }), ...more], ['A', 'C', ...more.map((u) => u.id)].map((id) => tenancy(id, { persons: 0 })), cost({ key: 'persons', amountCents: 18000, ...over }))
  const garden = restOf('landlord', [], { key: 'persons', unitIds: ['A', 'E', 'C'] })
  for (const more of [{}, BOUGHT, SOLD, { ownership: { from: '2025-01-02' } }]) {
    near(split(people({}), [], more), [13500, 0, 4500], `eigene Position ${JSON.stringify(more)}`)
    // Dieselben 180 € über einen Zwischenzähler, der alles misst
    const { units, tenancies } = people({})
    near(split(house(units, tenancies, cost({ ...garden, amountCents: 18000 }), [yearly('H', null, 100), yearly('S', null, 100)]), [], more), [13500, 0, 4500], `Zwischenzähler ${JSON.stringify(more)}`)
    // C und A unentgeltlich: Der Teil von C wird gekürzt, für A bleibt nichts.
    near(split(people({}), ['A', 'C'], more), [13500, 4500, 0], `unentgeltlich ${JSON.stringify(more)}`)
    near(split(people({}), ['A'], more), [13500, 0, 4500], `A unentgeltlich ${JSON.stringify(more)}`)
  }
  // Mit Teilnehmerliste A, E, C dasselbe: 180 € × 40/160 = 45 € für C, 135 € privat. Ein Laden L (100 m²), der nicht teilnimmt, ändert nichts.
  const listed = { participantUnitIds: ['A', 'E', 'C'] }
  near(split(people({}, AWAY, listed), []), [13500, 0, 4500], 'Teilnehmerliste')
  near(split(people({}, AWAY, listed, [unit('L', { ...SHOP, areaM2: 100 })]), []), [13500, 0, 4500], 'Teilnehmerliste ohne L')
  near(split(people({}, AWAY, listed), ['A', 'C'], BOUGHT), [13500, 4500, 0], 'Teilnehmerliste, unentgeltlich, Kauf')
  // Steht E nicht darauf, ist nichts privat, auch wenn ihre Personenzahl fehlt.
  near(split(people({}, AWAY, { participantUnitIds: ['A', 'C'] }), []), [0, 0, 18000], 'E nimmt nicht teil')
  // Mit einer eingetragenen Zahl ändert sich nichts: 0 heißt nach Fläche, eine Person allein trägt alles neben C.
  near(split(people({ selfPersons: 0 }), []), [6750, 0, 11250], '0 Personen')
  near(split(people({ selfPersons: 1 }), []), [13500, 0, 4500], 'eine Person')
  // C nur am 31.12. außerhalb: 180 € × 364/365 und an dem einen Tag drei Viertel.
  near(split(people({}, from('2025-12-31', 'ausgenommen')), []), [17988, 0, 12], 'ein Tag')
  // E bis 30.06. selbst genutzt, dann leer: 181 Tage 135 €, danach geht es nach Fläche, und nichts davon ist privat.
  near(split(people({ participates: true, selfUsed: false, usageChanges: [{ from: '2000-01-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' }] }), []), [6695, 0, 11305], 'bis 30.06.')
  // 40 % vorweg für den Laden L, 72 €. Von den 108 € der Wohnseite gehen 27 € an C, 81 € sind privat.
  near(split(people({}, AWAY, { commercialShare: { mode: 'percent', basisPoints: 4000 } }, [unit('L', SHOP)]), []), [8100, 0, 9900], 'Vorwegabzug')
  near(split(people({}, AWAY, { commercialShare: { mode: 'percent', basisPoints: 4000 } }, [unit('L', SHOP)]), [], BOUGHT), [8100, 0, 9900], 'Vorwegabzug, Kauf')
  assert.match(stepsOf(people({}), {}), /fehlt die Personenzahl/)
})

test('Nach Personen, E nur zeitweise selbst genutzt ohne Personenzahl, eine Garage nur zeitweise außerhalb: Der Teil der unentgeltlichen Wohnung wird gekürzt (#1585)', () => {
  // 1.200 €, niemand hat Personen. A und E 100 m², Garage G 40 m², leer. An Tagen mit Eigennutzung ist alles privat bis auf den Teil von G, an den übrigen gehört A
  // 100/240: 181 Tage sind 595,07 € und für A 247,95 €, 184 Tage 604,93 € und 252,05 €. Die eine Person einer leeren Garage zählt nicht.
  const between = (day: string, first: 'eigen' | 'vermietet' | 'ausgenommen', then: 'eigen' | 'vermietet' | 'ausgenommen') => ({ usageChanges: [{ from: '2000-01-01', usage: first }, { from: day, usage: then }] })
  const s = (e: Partial<SnapshotUnit>, g: Partial<SnapshotUnit>, shop = false) => house([unit('E', { areaM2: 100, ...e }), unit('A', { areaM2: 100 }), unit('G', { areaM2: 40, ...g }), ...(shop ? [unit('S', SHOP)] : [])],
    ['E', 'A', ...(shop ? ['S'] : [])].map((id) => tenancy(id, { persons: 0 })), cost({ key: 'persons', ...(shop ? { commercialShare: { mode: 'percent' as const, basisPoints: 4000 } } : {}) }))
  const [late, early] = [between('2025-07-01', 'vermietet', 'eigen'), between('2025-07-01', 'eigen', 'vermietet')]
  const [out, back, lastDay] = [between('2025-07-01', 'vermietet', 'ausgenommen'), between('2025-07-01', 'ausgenommen', 'vermietet'), between('2025-12-31', 'vermietet', 'ausgenommen')]
  // Ist G nur einen Teil des Jahres außerhalb, geht sein Teil vorweg ab, 604,93 € × 40/240 = 100,82 €, und der Rest, 1.099,18 €, liegt gleichmäßig auf den Tagen (#1592):
  // privat 184/365, 554,11 €, und A 181/365 × 100/240, 227,11 €. Bis 30.06. ebenso mit 99,18 € und 1.100,82 €: 545,89 € und 231,23 €.
  near(split(s(late, out), ['A']), [55411, 22711, 41878], 'beide ab 01.07.')
  near(split(s(early, back), ['A']), [54589, 23123, 42288], 'beide bis 30.06.')
  // G nur am 31.12.: 55 Cent vorweg, der Rest gleichmäßig auf den Tagen, A an 183 Tagen 100/240 und am 31.12. die Hälfte.
  near(split(s(early, lastDay), ['A']), [59480, 25221, 35299], 'G nur am 31.12.')
  // Mit 40 % Vorwegabzug für einen Laden dasselbe mit 720 €: 332,47 € privat, A 136,27 €.
  near(split(s(late, out, true), ['A']), [33247, 13627, 73126], 'Vorwegabzug, beide ab 01.07.')
  near(split(s(early, back, true), ['A']), [32753, 13874, 73373], 'Vorwegabzug, beide bis 30.06.')
  near(split(s(early, lastDay, true), ['A']), [35688, 15133, 69179], 'Vorwegabzug, G nur am 31.12.')
})

test('Zähler einer Wohnung, in deren Zimmern niemand eine Personenzahl hat, im Kaufjahr: Die Tage im eigenen Zimmer sind privat (#1450)', () => {
  // A 8 m³, W 2 m³, gleichmäßig über das Jahr, W nach Personen auf ihre Zimmer geteilt. Kauf 01.07.; Z2 bis 30.09. selbst genutzt, ohne Personenzahl,
  // sonst wie Z1 an einen Mieter ohne Personen vermietet. In der Besitzzeit A 960 €, W 240 €: 92 von 184 Tagen, also 120 €, neben dem
  // eigenen Zimmer ohne Personenzahl, sie sind privat. Die übrigen 120 € trägt der Vermieter, nach Fläche je 60 € für Z1 und Z2.
  const units = [unit('A'), unit('W', { participates: false }), unit('Z1', { areaM2: 25, parentUnitId: 'W' }),
    unit('Z2', { areaM2: 25, parentUnitId: 'W', usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2025-07-01', usage: 'eigen' }, { from: '2025-10-01', usage: 'vermietet' }] })]
  const tenancies = [tenancy('A'), tenancy('Z1', { persons: 0 }), tenancy('Z2', { persons: 0, end: '2025-06-30' }), tenancy('Z2', { id: 'z2b', persons: 0, start: '2025-10-01' })]
  const s = house(units, tenancies, cost({ ...WATER, roomSplit: 'persons' }), [['za', 'A', ['2024-12-31', 0], ['2025-12-31', 8]], ['zw', 'W', ['2024-12-31', 0], ['2025-12-31', 2]]])
  near(split(s, [], BOUGHT), [12000, 0, 108000], 'alles vermietet')
  near(split(s, ['A'], BOUGHT), [12000, 96000, 12000], 'A unentgeltlich')
  near(split(s, ['Z1'], BOUGHT), [12000, 6000, 102000], 'Z1 unentgeltlich')
})

test('Hauptzähler am 1. Januar statt am 31. Dezember abgelesen, Kauf im Jahr: derselbe hochgerechnete Rest wie in der Abrechnung (#1483)', () => {
  // A mit Zähler 365 m³, E (eigen) und B ohne, der Hauptzähler ab 01.01. mit 3 m³ am Tag, ihm fehlt der erste Tag. A 1 m³ am Tag, 2 m³ gehören
  // E und B, je zur Hälfte. Je Tag sind also 1/3 Eigenanteil und 1/3 bleibt für B: 400 € je Wohnung, auch in der Besitzzeit.
  const units = [unit('A'), unit('E', OWN), unit('B')]
  const s = house(units, [tenancy('A'), tenancy('B')], cost(WATER), [['za', 'A', ['2024-12-31', 0], ['2025-12-31', 365]], ['main', null, ['2025-01-01', 0], ['2025-12-31', 1092]]])
  for (const more of [{}, BOUGHT, { ownership: { transferMonth: '2025-07' } }] as Partial<Snapshot>[]) {
    near(split(s, ['B'], more), [40000, 40000, 40000], JSON.stringify(more))
  }
  // Nur A und E beteiligt, B mit eigenem Zähler: Der Rest nach Abzug von B gehört E, 1.200 € also je zur Hälfte.
  const some = house(units, [tenancy('A'), tenancy('B')], cost({ ...WATER, participantUnitIds: ['A', 'E'] }), [['za', 'A', ['2024-12-31', 0], ['2025-12-31', 365]], ['zb', 'B', ['2024-12-31', 0], ['2025-12-31', 365]],
    ['main', null, ['2024-12-31', 0], ['2025-12-31', 1095]]])
  for (const more of [{}, BOUGHT]) near(split(some, ['A'], more), [60000, 60000, 0], `Teilnehmer ${JSON.stringify(more)}`)
})

test('Lücke am Zähler einer Wohnung hinter dem Hauptzähler: Der Rest gehört zu ihr, nicht zur anderen Wohnung (#1520)', () => {
  // Hauptzähler 100 m³ (12 € je m³), B 40 m³ (480 €), A erst ab 30.06. abgelesen mit 30 m³. Der Rest, 30 m³, ist der Verbrauch von A davor: A 720 €.
  const water = (units: SnapshotUnit[], rented: string[]): SnapshotSource => house(units, rented.map((id) => tenancy(id)), cost(WATER),
    [stands('H', null, [START, 0], [HALF, 50], [END, 100]), stands('mA', 'A', [HALF, 0], [END, 30]), stands('mB', 'B', [START, 0], [HALF, 20], [END, 40])])
  near(split(water([unit('A'), unit('B')], ['A', 'B']), ['A']), [0, 72000, 48000], 'A unentgeltlich')
  near(split(water([unit('A'), unit('B')], ['A', 'B']), ['B']), [0, 48000, 72000], 'B unentgeltlich')
  near(split(water([unit('A', OWN), unit('B')], ['B']), []), [72000, 0, 48000], 'A selbst genutzt')
  // Kauf 01.07.: danach A 30 und B 20 von 50 m³, der Hauptzähler zeigt nicht mehr.
  near(split(water([unit('A'), unit('B')], ['A', 'B']), ['A'], BOUGHT), [0, 72000, 48000], 'A unentgeltlich, Kauf')
  near(split(water([unit('A', OWN), unit('B')], ['B']), [], BOUGHT), [72000, 0, 48000], 'A selbst genutzt, Kauf')
})

test('Rest des Hauptzählers beim Vermieter: Eine Wohnung ohne Messwert zählt mit ihren bewohnten Tagen, auch wenn sie an einem Zwischenzähler schon einen Teil hat (#1509)', () => {
  // Hauptzähler 100 m³ (12 € je m³), D 30 m³, Garten 20 m³ nach Personen auf B, C und D: je 80 €, für das leere B eine Person beim Vermieter.
  // Der Rest, 50 m³ (600 €), ist der Verbrauch von A (41 m²), B (26) und C (53), die keinen Zähler haben, nach Fläche und bewohnten Tagen. B vermietet: A 205 €, C 265 €.
  // B leer: A 600 × 41/94 = 261,70 €, C 338,30 €. B 181 Tage bewohnt: A 600 × 14.965/39.016 = 230,14 €, C 297,49 €; 184 Tage: 229,68 € und 296,90 €.
  // C hat dazu 80 € vom Garten. D ist gemessen und trägt nichts vom Rest.
  const rest = { referenceMeterId: 'H', behindMeterIds: ['mD'], key: 'landlord' as const, unitIds: null, subMeters: [{ meterId: 'S', target: { key: 'persons' as const, unitIds: ['B', 'C', 'D'] } }] }
  const units = [unit('A', { ...OWN, areaM2: 41 }), unit('B', { areaM2: 26 }), unit('C', { areaM2: 53 }), unit('D', { areaM2: 20 })]
  const water = (b: SnapshotTenancy[]): SnapshotSource => house(units, [...b, tenancy('C'), tenancy('D')], cost({ ...WATER, meterRest: rest }),
    [stands('H', null, [START, 0], [END, 100]), stands('S', null, [START, 0], [END, 20]), stands('mD', 'D', [START, 0], [END, 30])])
  const [empty, full] = [[26170, 41830, 52000], [20500, 34500, 65000]] as const
  for (const [what, b, year, bought] of [['leer', [], empty, empty], ['vermietet', [tenancy('B')], full, full],
    ['leer ab 01.07.', [tenancy('B', { end: HALF })], [23014, 37749, 59237], empty], ['leer bis 30.06.', [tenancy('B', { start: '2025-07-01' })], [22968, 37690, 59342], full]] as const) {
    near(split(water([...b]), ['C']), year, `B ${what}`)
    near(split(water([...b]), ['C'], BOUGHT), bought, `B ${what}, Kauf`)
  }
})

// Verteilter Rest: `behind` hängt hinter dem Hauptzähler H, `S` ist ein Zwischenzähler ohne Wohnung.
type RestKey = NonNullable<SnapshotCostItem['meterRest']>['key']
type RestTarget = NonNullable<SnapshotCostItem['meterRest']>['subMeters'][number]['target']
const restOf = (key: RestKey, behind: string[], garden?: RestTarget): Partial<SnapshotCostItem> => ({ ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: behind, key, unitIds: null, subMeters: garden === undefined ? [] : [{ meterId: 'S', target: garden }] } })
const yearly = (id: string, unitId: string | null, value: number): Stands => stands(id, unitId, [START, 0], [HALF, value / 2], [END, value])
const SOLD: Partial<Snapshot> = { ownership: { transferMonth: '2025-07' } }

test('Zwischenzähler beim Vermieter: Er gehört nach Fläche allen Einheiten, nur der echte Rest denen ohne Messwert (#1509)', () => {
  // C 30 m³, D 40 m³, Garten 30 m³ beim Vermieter, A selbst genutzt ohne Zähler; A 40, C 60, D 50 m².
  // Hauptzähler 120 m³ (10 € je m³): Der Rest, 20 m³, ist der Verbrauch von A: 200 €. Vom Garten, 300 €, gehören A 40/150: 80 €.
  // Hauptzähler 100 m³ (12 € je m³): kein Rest, vom Garten, 360 €, gehören A 96 €.
  const units = [unit('A', { ...OWN, areaM2: 40 }), unit('C', { areaM2: 60 }), unit('D')]
  for (const key of ['landlord', 'selfUse'] as const) for (const more of [{}, BOUGHT, SOLD]) {
    const s = (main: number) => house(units, [tenancy('C'), tenancy('D')], cost(restOf(key, ['mC', 'mD'], 'landlord')), [yearly('H', null, main), yearly('S', null, 30), yearly('mC', 'C', 30), yearly('mD', 'D', 40)])
    near(split(s(120), ['C'], more), [28000, 42000, 50000], `Rest 20, ${key}, ${JSON.stringify(more)}`)
    near(split(s(100), ['C'], more), [9600, 50400, 60000], `ohne Rest, ${key}, ${JSON.stringify(more)}`)
  }
})

test('Zwischenzähler beim Vermieter, der Hauptzähler zeigt keinen Rest: Der Garten geht an alle, auch an gemessene Wohnungen (#1509)', () => {
  // Je 50 m², 12 € je m³. S selbst genutzt 40 m³, B 40 m³, L leer ohne Zähler. Hof 10 m³ nach Personen auf B und L: je 60 €. Garten 10 m³ (120 €) beim
  // Vermieter: je 40 €. Privat 480 + 40 = 520 €, B 480 + 60 + 40 = 580 €, L 100 €.
  const yard = { ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: ['mS', 'mB'], key: 'landlord' as const, unitIds: null, subMeters: [{ meterId: 'Y', target: { key: 'persons' as const, unitIds: ['B', 'L'] } }, { meterId: 'S', target: 'landlord' as const }] } }
  const a = house([unit('S', OWN), unit('B'), unit('L')], [tenancy('B')], cost(yard), [yearly('H', null, 100), yearly('Y', null, 10), yearly('S', null, 10), yearly('mS', 'S', 40), yearly('mB', 'B', 40)])
  // S ohne Zähler, B 80 m³, Garten 20 m³ (240 €). Zu zweit je 120 €, mit einer leeren dritten Wohnung je 80 €.
  const b = (third: SnapshotUnit[]) => house([unit('S', OWN), unit('B'), ...third], [tenancy('B')], cost(restOf('landlord', ['mB'], 'landlord')), [yearly('H', null, 100), yearly('S', null, 20), yearly('mB', 'B', 80)])
  for (const more of [{}, BOUGHT, SOLD]) {
    near(split(a, ['B'], more), [52000, 58000, 10000], `mit Hof, ${JSON.stringify(more)}`)
    near(split(b([]), ['B'], more), [12000, 108000, 0], `zwei Wohnungen, ${JSON.stringify(more)}`)
    near(split(b([unit('L')]), ['B'], more), [8000, 104000, 8000], `drei Wohnungen, ${JSON.stringify(more)}`)
  }
})

test('Eigene Wohnung mit einem Zähler, der nicht hinter dem Bezugszähler hängt: Sie ist gemessen und hat am Rest keinen Teil (#1509)', () => {
  // Hauptzähler 100 m³ (12 € je m³), D 40 m³. A selbst genutzt, 40 m², mit eigenem Zähler woanders. C ohne Zähler: Der Rest, 720 €, gehört C.
  // Ist auch C gemessen (40 m³), fehlt keiner ein Messwert: 240 € nach Fläche an alle, A 40/150: 64 €, C 60/150: 96 € neben 480 €.
  const units = [unit('A', { ...OWN, areaM2: 40 }), unit('C', { areaM2: 60 }), unit('D')]
  for (const key of ['landlord', 'selfUse'] as const) for (const more of [{}, BOUGHT, SOLD]) {
    const s = (behind: string[], extra: Stands[]) => house(units, [tenancy('C'), tenancy('D')], cost(restOf(key, behind)), [yearly('H', null, 100), yearly('mA', 'A', 30), yearly('mD', 'D', 40), ...extra])
    near(split(s(['mD'], []), ['C'], more), [0, 72000, 48000], `C ohne Zähler, ${key}, ${JSON.stringify(more)}`)
    near(split(s(['mC', 'mD'], [yearly('mC', 'C', 40)]), ['C'], more), [6400, 57600, 56000], `C gemessen, ${key}, ${JSON.stringify(more)}`)
  }
})

const stepsOf = (s: SnapshotSource, more: Partial<Snapshot> = {}): string => (taxReport({ ...snapshotOf(s, YEAR), ...more }).expenses.items.find((x) => x.costItemId === 'p')?.steps ?? []).map((x) => `${x.label}: ${x.value}`).join('\n')

test('Der ganze Rest geht nach Fläche und bewohnten Tagen an die Wohnungen ohne Messwert, bei jeder Einstellung (#1509)', () => {
  // Hauptzähler 100 m³ (12 € je m³), D 40 m³, Rest 720 €. Ohne Zähler sind A (selbst genutzt, 40 m²), B (leer, 20 m²) und C (60 m²). B hat niemand bewohnt:
  // A 720 € × 40/100 = 288 €, C 432 €, wie die Abrechnung.
  const units = [unit('A', { ...OWN, areaM2: 40 }), unit('B', { areaM2: 20 }), unit('C', { areaM2: 60 }), unit('D')]
  const s = (item: Partial<SnapshotCostItem>) => house(units, [tenancy('C'), tenancy('D')], cost(item), [yearly('H', null, 100), yearly('mD', 'D', 40)])
  for (const [what, item] of [['ohne Angabe', WATER], ...(['landlord', 'selfUse', 'standard'] as const).map((key) => [key, { ...restOf(key, ['mD']), ...(key === 'standard' ? { meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [] } } : {}) }] as const)] as const) {
    for (const more of [{}, BOUGHT, SOLD]) near(split(s(item), ['C'], more), [28800, 43200, 48000], `${what}, ${JSON.stringify(more)}`)
  }
  assert.equal(computeSettlement(snapshotOf(s(WATER), YEAR)).selfUsedShareCents, 28800)
  // Beide sagen dasselbe, also kein weiterer Hinweis; im Kaufjahr nennt der Rechenweg die Aufteilung.
  assert.doesNotMatch(stepsOf(s(WATER)), /ohne Messwert/)
  assert.match(stepsOf(s(WATER), BOUGHT), /Hinweis: .*nach Wohnfläche und bewohnten Tagen/)
  // S selbst genutzt ohne Zähler, B und C gemessen, L leer ohne Zähler: Der Rest, 30 m³ (360 €), ist ganz der von S.
  const alone = house([unit('S', OWN), unit('B'), unit('C'), unit('L', { areaM2: 30 })], [tenancy('B'), tenancy('C')], cost(WATER), [yearly('H', null, 100), yearly('mB', 'B', 30), yearly('mC', 'C', 40)])
  for (const more of [{}, BOUGHT, SOLD]) near(split(alone, [], more), [36000, 0, 84000], `L leer, ${JSON.stringify(more)}`)
  // Fehlt der eigenen Wohnung die Fläche, zählt sie mit der von C, also je die Hälfte, und der Rechenweg fragt danach (#1613).
  const bare = { ...s(WATER), units: units.map((u) => (u.id === 'A' ? { ...u, areaM2: 0 } : u)) }
  near(split(bare, []), [36000, 0, 84000], 'A ohne Fläche')
  assert.match(stepsOf(bare), /Für A fehlt die Fläche, .* Bitte tragen Sie die Fläche/)
})

test('Hat keine Wohnung ohne Messwert bewohnte Tage, geht der Rest nach Fläche und Tagen an alle (#1509)', () => {
  // Hauptzähler 100 m³ (12 € je m³), S selbst genutzt 20 m³ (40 m²), D 40 m³ (40 m²), B leer ohne Zähler (20 m²), Rest 480 €: S 240 + 192 = 432 €, D 480 + 192 = 672 €.
  const units = [unit('S', { ...OWN, areaM2: 40 }), unit('D', { areaM2: 40 }), unit('B', { areaM2: 20 })]
  const s = (b: SnapshotTenancy[], item = WATER) => house(units, [tenancy('D'), ...b], cost(item), [yearly('H', null, 100), yearly('mS', 'S', 20), yearly('mD', 'D', 40)])
  for (const item of [WATER, restOf('landlord', ['mS', 'mD']), restOf('selfUse', ['mS', 'mD'])]) {
    // Ohne Angabe verteilt schon die Abrechnung alles im Verhältnis der Zähler, 20 zu 40: Dann bleibt kein Rest.
    for (const more of [{}, BOUGHT, SOLD]) near(split(s([], item), ['D'], more), item.meterRest ? [43200, 67200, 9600] : [40000, 80000, 0], `B leer, ${item.meterRest?.key}, ${JSON.stringify(more)}`)
    // B bis 30.06. vermietet: Über das Jahr gehört der Rest B. Nach dem Kauf steht B nur leer.
    near(split(s([tenancy('B', { end: HALF })], item), ['D']), [24000, 48000, 48000], `B bis 30.06., ${item.meterRest?.key}`)
    near(split(s([tenancy('B', { end: HALF })], item), ['D'], BOUGHT), [43200, 67200, 9600], `B bis 30.06., ${item.meterRest?.key}, Kauf`)
  }
})

test('Zimmer außerhalb am Zwischenzähler oder am Rest nach Einheiten: Es zählt nicht doppelt (#1489, #163)', () => {
  // W 50 m², Wohnung F mit den Zimmern Z1 und Z2, je 25 m², Z2 außerhalb: Z2 ein Viertel nach Fläche, 300 €. Von 900 € W eine Einheit, Z1 eine halbe: 600 und 300 €.
  const units = [unit('W'), unit('F'), unit('Z1', { areaM2: 25, parentUnitId: 'F' }), unit('Z2', { areaM2: 25, parentUnitId: 'F', participates: false })]
  for (const [what, item, meters] of [['Zwischenzähler', restOf('landlord', [], { key: 'units', unitIds: ['W', 'Z1', 'Z2'] }), [yearly('S', null, 10)]], ['Rest', { ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: [], key: 'units', unitIds: ['W', 'Z1', 'Z2'], subMeters: [] } }, []]] as [string, Partial<SnapshotCostItem>, Stands[]][]) {
    const s = house(units, ['W', 'Z1', 'Z2'].map((id) => tenancy(id)), cost(item), [yearly('H', null, 10), ...meters])
    for (const more of [{}, BOUGHT, SOLD]) for (const [id, cents] of [['W', 60000], ['Z1', 30000], ['Z2', 30000]] as const) near(split(s, [id], more), [0, cents, 120000 - cents], `${what}, ${id}, ${JSON.stringify(more)}`)
  }
})

test('Zwischenzähler oder Rest mit Schlüssel rechnet wie eine Position mit diesem Schlüssel, auch bei Zeiten außerhalb (#163)', () => {
  // Nach Personen, W 50 m², X 100 m², je eine Person, X ab 01.07. außerhalb. X nimmt ab 01.07. zwei Drittel von 604,93 €, 403,29 €. Vom Rest,
  // 796,71 €, trägt X 181 von 181 + 365 Personentagen, 264,11 € (#1592): 667,40 €.
  const units = [unit('W'), unit('X', { areaM2: 100, ...from('2025-07-01', 'ausgenommen') })]
  const s = (item: Partial<SnapshotCostItem>, meters: Stands[]) => house(units, [tenancy('W'), tenancy('X')], cost(item), meters)
  const ids = ['W', 'X']
  for (const [more, want] of [[{}, 66740], [BOUGHT, 80000], [SOLD, 60000]] as const) for (const [what, x] of [
    ['Position', s({ key: 'persons' }, [])],
    ['Zwischenzähler', s(restOf('landlord', [], { key: 'persons', unitIds: ids }), [yearly('H', null, 10), yearly('S', null, 10)])],
    ['Rest', s({ ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: [], key: 'persons', unitIds: ids, subMeters: [] } }, [yearly('H', null, 10)])]] as const) near(split(x, ['X'], more), [0, want, 120000 - want], `${what}, ${JSON.stringify(more)}`)
})

test('Gewählter Bezugszähler: Eine Einheit außerhalb zählt am Rest nur, wenn sie dort genannt ist (#1509)', () => {
  // R misst 100 m³ (12 € je m³), B 40 m³. S selbst genutzt ohne Zähler, X außerhalb ohne Zähler, 200 m². Ob X hinter R hängt, weiß niemand: Der Rest, 720 €, ist der von S.
  // Am Hauptzähler des Hauses hängt auch X: S 720 × 50/250 = 144 €.
  const units = [unit('S', OWN), unit('B'), unit('X', { areaM2: 200, participates: false })]
  const s = (item: Partial<SnapshotCostItem>, meters: Stands[] = [yearly('mB', 'B', 40)]) => house(units, [tenancy('B'), tenancy('X')], cost(item), [yearly('H', null, 100), ...meters])
  const byArea = (unitIds: string[] | null) => ({ ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: [], key: 'area' as const, unitIds, subMeters: [] } })
  for (const more of [{}, BOUGHT, SOLD]) {
    near(split(s(restOf('landlord', ['mB'])), [], more), [72000, 0, 48000], `gewählt, ${JSON.stringify(more)}`)
    // Der Hauptzähler des Hauses daneben ändert nichts: Gewählt ist ein Zähler, der nur einen Teil misst.
    near(split(s(restOf('landlord', ['mB']), [yearly('mB', 'B', 40), yearly('HH', null, 500)]), [], more), [72000, 0, 48000], `gewählt neben dem Hauptzähler, ${JSON.stringify(more)}`)
    near(split(s(WATER), [], more), [14400, 0, 105600], `Hauptzähler, ${JSON.stringify(more)}`)
    // Nach Fläche, S und B ohne Zähler: je 600 €. Steht X ausdrücklich auf der Liste, S 1.200 × 50/300 = 200 €.
    near(split(s(byArea(null), []), [], more), [60000, 0, 60000], `nach Fläche, ${JSON.stringify(more)}`)
    near(split(s(byArea(['S', 'B', 'X']), []), [], more), [20000, 0, 100000], `nach Fläche mit X, ${JSON.stringify(more)}`)
    // Alle gemessen, X nicht genannt: Der Rest, 240 €, geht nach Fläche an S und B. S 480 + 120 = 600 €.
    near(split(s(restOf('landlord', ['mS', 'mB']), [yearly('mS', 'S', 40), yearly('mB', 'B', 40)]), [], more), [60000, 0, 60000], `alle gemessen, ${JSON.stringify(more)}`)
  }
  assert.match(stepsOf(s(restOf('landlord', ['mB']))), /Hinweis: X hat keinen Zähler mit Ständen und zählt hier nicht mit/)
  assert.match(stepsOf(s(restOf('landlord', ['mB']))), /Ohne einen solchen Zähler bleibt es bei dieser Rechnung\./)
  assert.match(stepsOf(s(byArea(null), [])), /Hinweis: X hat keinen Zähler mit Ständen und zählt hier nicht mit/)
  assert.doesNotMatch(stepsOf(s(WATER)), /zählt hier nicht mit/)
  // Hat X einen abgelesenen Zähler, der nicht hinter R hängt, ist X woanders gemessen: Der Betrag bleibt, der Hinweis entfällt.
  const elsewhere = s(restOf('landlord', ['mB']), [yearly('mB', 'B', 40), yearly('mX', 'X', 30)])
  near(split(elsewhere, []), [72000, 0, 48000], 'X woanders gemessen')
  assert.doesNotMatch(stepsOf(elsewhere), /zählt hier nicht mit/)
})

test('Der Hauptzähler des Hauses steht ausdrücklich als Bezugszähler in der Position: Er bleibt der Hauptzähler (#1509)', () => {
  // Wie oben, H ist aber der einzige Hauptzähler: Auch X hängt daran, S 720 × 50/250 = 144 €. Gibt es zwei, misst der gewählte nur einen Teil: 720 €.
  const units = [unit('S', OWN), unit('B'), unit('X', { areaM2: 200, participates: false })]
  const s = house(units, [tenancy('B'), tenancy('X')], cost(restOf('landlord', ['mB'])), [yearly('H', null, 100), yearly('mB', 'B', 40), yearly('H2', null, 50)])
  const main = (ids: string[]): SnapshotSource => ({ ...s, meters: s.meters.filter((m) => m.unitId !== null || ids.includes(m.id)).map((m) => ({ ...m, scope: 'property' as const })) })
  for (const more of [{}, BOUGHT, SOLD]) {
    near(split(main(['H']), [], more), [14400, 0, 105600], `ein Hauptzähler, ${JSON.stringify(more)}`)
    near(split(main(['H', 'H2']), [], more), [72000, 0, 48000], `zwei Hauptzähler, ${JSON.stringify(more)}`)
  }
  assert.doesNotMatch(stepsOf(main(['H'])), /zählt hier nicht mit/)
})

test('Gewählter Bezugszähler: Ein Zimmer außerhalb ist genannt, wenn der Zähler seiner Wohnung dahinter hängt (#1509, #573)', () => {
  // R 100 m³ (12 € je m³), der Rest nach Fläche. S selbst genutzt, 50 m², 40 m³. Wohnung F mit dem Zähler mF, 40 m³, und den Zimmern Z1 und Z2, je 25 m²; Z2 außerhalb.
  // Den Rest, 240 €, teilen S und beide Zimmer: S 480 + 240 × 50/100 = 600 €. Ohne Z2 wären es 480 + 160 = 640 €.
  const units = [unit('S', OWN), unit('F'), unit('Z1', { areaM2: 25, parentUnitId: 'F' }), unit('Z2', { areaM2: 25, parentUnitId: 'F', participates: false })]
  const item = cost({ ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: ['mS', 'mF'], key: 'area', unitIds: null, subMeters: [] } })
  const s = house(units, [tenancy('Z1'), tenancy('Z2')], item, [yearly('H', null, 100), yearly('mS', 'S', 40), yearly('mF', 'F', 40)])
  near(split(s, []), [60000, 0, 60000])
})

test('Verkaufsjahr, Rest des Hauptzählers nach Fläche, keine Einheit außerhalb: Der Rechenweg nennt keine Zeit außerhalb (#1509)', () => {
  // H 100 m³, C und D messen 20 und 30 m³ ungleich über das Jahr, den Rest teilen beide nach Fläche.
  const cheap = { localRents: [{ from: '2010-01', monthlyCents: 100000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }
  for (const amountCents of [120000, 120007, 120014, 120021, 120028, 120035, 120042, 120049]) {
    const s = house([unit('C', { ...cheap, areaM2: 77 }), unit('D', { ...cheap, areaM2: 116 }), unit('S', { ...from('2025-02-01', 'eigen'), areaM2: 82 })], [tenancy('C'), tenancy('D'), tenancy('S')],
      { ...cost(restOf('area', ['mC', 'mD', 'mS'])), amountCents }, [yearly('H', null, 100), stands('mC', 'C', [START, 0], [HALF, 17], [END, 20]), stands('mD', 'D', [START, 0], [HALF, 3], [END, 30]), yearly('mS', 'S', 11)])
    const report = taxReport({ ...snapshotOf(s, YEAR), ...SOLD })
    assert.doesNotMatch(JSON.stringify(report), /Zeitweise gehörte keine der Wohnungen/, String(amountCents))
  }
})

test('Rest des Hauptzählers nach Fläche, eine Wohnung ab Juli außerhalb: Der Satz an der dauerhaft vermieteten sagt nicht, niemand habe dazugehört (#1509)', () => {
  // Hier trägt C an jedem Tag einen Teil des Rests. Die Abrechnung gibt C ab Juli auch den Teil von D, für die Steuer zählt also weniger.
  const cheap = { localRents: [{ from: '2010-01', monthlyCents: 100000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }
  const s = house([unit('C', { ...cheap, areaM2: 60 }), unit('D', { areaM2: 60, usageChanges: [{ from: HALF, usage: 'ausgenommen' as const }] })], [tenancy('C'), tenancy('D')],
    cost(restOf('area', ['mC', 'mD'])), [yearly('H', null, 100), yearly('mC', 'C', 20), yearly('mD', 'D', 20)])
  const text = JSON.stringify(taxReport(snapshotOf(s, YEAR)))
  assert.doesNotMatch(text, /Zeitweise gehörte keine der Wohnungen/)
  assert.match(text, / statt [\d.,]+ € Anteil /)
  assert.match(text, /ein anderer Betrag als der Anteil laut Abrechnung/)
})

test('Zwischenzähler nach Personen, der eigenen Wohnung fehlt die Personenzahl: Ihre Zeit ist ganz privat (#1424, #1509)', () => {
  // Garten 20 von 100 m³, 240 €, nach Personen an S und B. B hat 0 Personen, für S fehlt die Angabe: 240 € privat, nicht nach Fläche 120 €. S 30 m³ (360 €), B 50 m³ (600 €).
  const units = [unit('S', { participates: false, selfUsed: true }), unit('B')]
  const s = house(units, [tenancy('B', { persons: 0 })], cost(restOf('landlord', ['mS', 'mB'], { key: 'persons', unitIds: ['S', 'B'] })), [yearly('H', null, 100), yearly('S', null, 20), yearly('mS', 'S', 30), yearly('mB', 'B', 50)])
  for (const more of [{}, BOUGHT, SOLD]) near(split(s, [], more), [60000, 0, 60000], JSON.stringify(more))
})

test('Gewählter Bezugszähler: Fehlen dem Zähler einer Einheit außerhalb Ablesungen, gehört ihr der Rest dieser Tage mit (#1509)', () => {
  // H 100 m³ (12 € je m³), B 40 m³, X außerhalb erst ab 30.06. abgelesen, 10 m³. Rest 50 m³ (600 €): S ohne Zähler 365 Tage, X 181 Tage, gleich groß: S 600 × 365/546 = 401,10 €.
  const units = [unit('S', OWN), unit('B'), unit('X', { participates: false })]
  const s = house(units, [tenancy('B'), tenancy('X')], cost(restOf('landlord', ['mB', 'mX'])), [yearly('H', null, 100), yearly('mB', 'B', 40), stands('mX', 'X', [HALF, 0], [END, 10])])
  near(split(s, ['X']), [40110, 31890, 48000])
})

test('Rest und Zwischenzähler mit Schlüssel: Randlagen, je von Hand gerechnet (#1509, #163)', () => {
  // Pauschale: Den Rest, 1.200 €, teilen A und B nach Einheiten. B bis 30.06. vermietet, 600 € × 181/365 = 297,53 €, auch wenn die Pauschale ihn trägt.
  const flat = house([unit('A'), unit('B')], [tenancy('A'), tenancy('B', { end: HALF, costModel: 'flatRate' })], cost(restOf('units', [])), [yearly('H', null, 30)])
  near(split(flat, ['B']), [0, 29753, 90247], 'Pauschale')
  // Hauptzähler 80 m³ (15 € je m³), Garten 20 m³ an A: 300 €. Den Rest, 900 €, sollen Personen teilen, es gibt aber keine: nach Fläche und Tagen A 450 €, auch neben Leerstand in B.
  const nobody = house([unit('A'), unit('B')], [tenancy('A', { persons: 0 }), tenancy('B', { persons: 0, end: HALF })], cost(restOf('persons', [], { key: 'direct', unitIds: ['A'] })), [yearly('H', null, 80), yearly('S', null, 20)])
  near(split(nobody, ['A']), [0, 75000, 45000], 'niemand mit Personen')
  // Rest 60 von 80 m³, 900 €, nach Fläche: A (50 m²) 300 €, B (100 m²) 600 €. Garten 300 € nach Personen, der verbilligten B fehlt die Zahl: bis 30.06. nach Fläche zwei Drittel, 99,18 € (#1617). Danach ist A außerhalb und nimmt ein
  // Drittel von 151,23 € vorweg. Den Rest, 249,59 €, teilen A mit 362 Personentagen und B, dessen 184 Tage allein mit zwei Personen wiegen, 368: 125,82 € (#1592).
  const units = [unit('A', from('2025-07-01', 'ausgenommen')), unit('B', { areaM2: 100 })]
  const later = house(units, [tenancy('A', { persons: 2 }), tenancy('B', { persons: 0 })], cost(restOf('landlord', [], { key: 'persons', unitIds: ['A', 'B'] })), [yearly('H', null, 80), yearly('S', null, 20)])
  near(split(later, ['B']), [0, 82500, 37500], 'Garten nach Personen, B ohne')
  // Kauf 01.07., danach misst nur noch der Garten: 10 von 40 m³, 300 € an L ohne Fläche. Die übrigen 900 € gehören nach Fläche B und C, je 450 €, nicht die ganze Position,
  // wenn L ein Stellplatz ist. Als Wohnung zählt L mit der durchschnittlichen Fläche, 50 m², also je 300 € (#1609).
  const still = (id: string, unitId: string, v: number): Stands => stands(id, unitId, [START, 0], [HALF, v], [END, v])
  const quiet = (over: Partial<SnapshotUnit>) => house([unit('L', { ...from('2025-07-01', 'ausgenommen'), areaM2: 0, ...over }), unit('B'), unit('C')], ['L', 'B', 'C'].map((id) => tenancy(id)), cost(restOf('meter', ['mL', 'mB', 'mC'], { key: 'units', unitIds: ['L'] })),
    [stands('H', null, [START, 0], [HALF, 90], [END, 130]), still('mL', 'L', 40), still('mB', 'B', 20), still('mC', 'C', 20), yearly('S', null, 20)])
  near(split(quiet({ kind: 'stellplatz' }), ['B'], BOUGHT), [0, 45000, 75000], 'ohne Verbrauch in der Besitzzeit')
  near(split(quiet({}), ['B'], BOUGHT), [0, 30000, 90000], 'ohne Verbrauch in der Besitzzeit, L Wohnung')
  // S und D ohne Zähler, für S fehlt die Fläche: S zählt mit der von D, also je die Hälfte (#1613). Der Rechenweg nennt die Schätzung, auch im Kaufjahr.
  const why = house([unit('S', { ...OWN, areaM2: 0 }), unit('D')], [tenancy('D')], cost(restOf('selfUse', [])), [yearly('H', null, 100)])
  for (const more of [{}, BOUGHT]) {
    near(split(why, [], more), [60000, 0, 60000], 'S ohne Fläche')
    assert.match(stepsOf(why, more), /Für S fehlt die Fläche/)
  }
})

test('Rest im Verhältnis der Zähler: Auch eine Einheit außerhalb trägt ihren Teil (#163)', () => {
  // Hauptzähler 120 m³ (10 € je m³), S selbst genutzt, C außerhalb, D je 30 m³: Vom Rest, 30 m³, je ein Drittel, jeder 400 €.
  const units = [unit('S', OWN), unit('C', { participates: false }), unit('D')]
  const s = (unitIds: string[] | null) => house(units, [tenancy('C'), tenancy('D')], cost({ ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: ['mS', 'mC', 'mD'], key: 'meter', unitIds, subMeters: [] } }), [yearly('H', null, 120), ...units.map((u) => yearly(`m${u.id}`, u.id, 30))])
  for (const more of [{}, BOUGHT, SOLD]) near(split(s(null), ['C'], more), [40000, 40000, 40000], JSON.stringify(more))
  // Nur S und D sollen ihn tragen: S und D 300 + 150 €, C 300 €.
  near(split(s(['S', 'D']), ['C']), [45000, 30000, 45000], 'nur S und D')
})

test('Wohnung außerhalb der Abrechnungseinheit am Zwischenzähler oder am Rest: Ihr Teil geht nach Fläche ab, wie bei jedem Schlüssel über Wohnungen (#163)', () => {
  // Hauptzähler 33 m³, Garten 11 m³ (400 €), Rest 22 m³ (800 €). W0 89 m², W1 außerhalb, 23 m², unentgeltlich. W1 trägt vom Garten 400 € × 23/112 = 82,14 €
  // und vom Rest 164,29 €, zusammen 246,43 €. Die Abrechnung legt den Garten ganz auf W0.
  const units = [unit('W0', { areaM2: 89 }), unit('W1', { areaM2: 23, participates: false })]
  const s = (item: Partial<SnapshotCostItem>, list = units) => house(list, [tenancy('W0'), tenancy('W1')], cost(item), [yearly('H', null, 33), yearly('S', null, 11)])
  for (const key of ['persons', 'units', 'area'] as const) for (const more of [{}, BOUGHT, SOLD]) {
    near(split(s(restOf('landlord', [], { key, unitIds: ['W0', 'W1'] })), ['W1'], more), [0, 24643, 95357], `Garten ${key}, ${JSON.stringify(more)}`)
    near(split(s({ ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: [], key, unitIds: ['W0', 'W1'], subMeters: [] } }), ['W1'], more), [0, 24643, 95357], `Rest ${key}, ${JSON.stringify(more)}`)
  }
  // Der Garten gehört W1 allein: 400 € + 164,29 €.
  for (const target of [{ key: 'direct' as const, unitIds: ['W1'] }, { key: 'persons' as const, unitIds: ['W1'] }]) near(split(s(restOf('landlord', [], target)), ['W1']), [0, 56429, 63571], `Garten für W1, ${target.key}`)
  // W0 selbst genutzt: Ihr bleibt der ganze übrige Teil.
  near(split({ ...s(restOf('landlord', [], { key: 'persons', unitIds: ['W0', 'W1'] }), [unit('W0', { ...OWN, areaM2: 89 }), units[1] ?? assert.fail()]), tenancies: [tenancy('W1')] }, ['W1']), [95357, 24643, 0], 'W0 selbst genutzt')
  // Erst ab 01.07. außerhalb, nach Einheiten: bis dahin die Hälfte, danach 23/112. Garten 400 € × (181/2 + 184 × 23/112)/365 = 140,59 €, dazu 164,29 €.
  near(split(s(restOf('landlord', [], { key: 'units', unitIds: ['W0', 'W1'] }), [unit('W0', { areaM2: 89 }), unit('W1', { areaM2: 23, ...from('2025-07-01', 'ausgenommen') })]), ['W1']), [0, 30488, 89512], 'ab 01.07. außerhalb')
})

test('Der Zufallsbestand, an dem es auffiel: 612,42 € privat (#1509)', () => {
  // Hauptzähler 128 m³, W0 4 m³, Garten 45 m³ nach Personen, 30 m³ ausgenommen: Rest 128 - 4 - 45 - 30 = 49 m³.
  // Verteilt werden 4 + 45 + 49 = 98 m³ für 2.808,18 €, auf den Rest entfallen 49/98 = 1.404,09 €. Ohne Zähler sind W1 (selbst genutzt, 41 m²),
  // W2 (26 m²) und W3 (53 m²). W2 steht das ganze Jahr leer und hat kaum etwas verbraucht: 1.404,09 € × 41/94 = 612,42 €.
  const rest = { referenceMeterId: 'H', behindMeterIds: ['m0'], key: 'landlord' as const, unitIds: null, subMeters: [{ meterId: 'S', target: { key: 'persons' as const, unitIds: ['W0', 'W1', 'W2', 'W3'] } }, { meterId: 'X', target: 'excluded' as const }] }
  const s = house([unit('W0', { areaM2: 0 }), unit('W1', { ...OWN, areaM2: 41, selfPersons: 0 }), unit('W2', { areaM2: 26 }), unit('W3', { areaM2: 53 })],
    [tenancy('W0', { persons: 3 }), tenancy('W3', { persons: 2 })], cost({ ...WATER, amountCents: 280818, meterRest: rest }),
    [stands('H', null, [START, 0], [END, 128]), stands('S', null, [START, 0], [END, 45]), stands('X', null, [START, 0], [END, 30]), stands('m0', 'W0', [START, 0], [END, 4])])
  near([split(s, [])[0]], [61242])
})

test('Invariante: Rest und Zwischenzähler gehören jeden Tag den Einheiten nach festen Regeln, gleich wie die Abrechnung sie führt (#1509, #163)', () => {
  // Vier Mengen, alle gleichmäßig über das Jahr: der eigene Zähler; der Rest des Hauptzählers nach Fläche unter den Einheiten ohne Messwert, mit ihren bewohnten Tagen, ohne
  // solche unter allen; der Hof, den der Vermieter trägt, nach Fläche unter allen; der Garten nach seinem Schlüssel unter seinen Wohnungen, eine außerhalb nimmt
  // vorab ihren Teil nach Fläche; nach Personen teilen alle Personentage des Zeitraums, was dann übrig ist (#1592). Der Teil eines Tages gehört dem, der die Einheit an ihm hat: Ihnen (privat), dem Mieter oder niemandem (leer).
  const rnd = makeRng(Number(process.env.INV_SEED ?? 1509))
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)] ?? assert.fail('leer')
  const sum = (list: readonly number[]): number => list.reduce((a, x) => a + x, 0)
  // Wer die Einheit im ersten und im zweiten Halbjahr hat: selbst genutzt, Mieter, leer, Mieter außerhalb der Abrechnung
  const KINDS = { let: 'mm', empty: 'll', first: 'ml', second: 'lm', own: 'ee', ownLet: 'em', letOwn: 'me', out: 'aa', outLater: 'ma' } as const
  type Kind = keyof typeof KINDS
  const over = (kind: Kind): Partial<SnapshotUnit> => (kind === 'own' ? OWN : kind === 'out' ? { participates: false } : kind === 'ownLet' ? from('2025-07-01', 'vermietet', 'eigen') : kind === 'letOwn' ? from('2025-07-01', 'eigen') : kind === 'outLater' ? from('2025-07-01', 'ausgenommen') : {})
  const held = (kind: Kind): Partial<SnapshotTenancy>[] => (kind === 'own' || kind === 'empty' ? [] : kind === 'first' || kind === 'letOwn' ? [{ end: HALF }] : kind === 'second' || kind === 'ownLet' ? [{ start: '2025-07-01' }] : [{}])
  const seen = { yard: 0, elsewhere: 0, outside: 0, rooms: 0, ownRest: 0, byMeter: 0, apart: 0 }
  for (let i = 0; i < Number(process.env.INV_TO ?? 600); i++) {
    const flats = Array.from({ length: 2 + Math.floor(rnd() * 4) }, (_, k) => {
      const kind = pick<Kind>(k === 0 ? ['let'] : ['own', 'own', 'let', 'let', 'empty', 'first', 'second', 'ownLet', 'letOwn', 'out', 'out', 'outLater'])
      const can = ['let', 'own', 'out'].includes(kind)
      return { id: `W${k}`, area: 20 + Math.floor(rnd() * 80), kind, use: can && rnd() < 0.5 ? 10 + Math.floor(rnd() * 40) : null, elsewhere: kind === 'own' && rnd() < 0.3, cheap: rnd() < 0.5, room: false }
    }).map((x) => ({ ...x, use: x.elsewhere ? null : x.use }))
    // Manchmal sind die letzten beiden Zimmer einer Wohnung F ohne Zähler.
    const rooms = flats.length > 2 && rnd() < 0.3
    if (rooms) for (const x of flats.slice(-2)) Object.assign(x, { room: true, use: null, elsewhere: false, kind: x.kind === 'out' || x.kind === 'outLater' ? 'empty' : x.kind })
    const [garden, yard, rest] = [Math.floor(rnd() * 40), rnd() < 0.5 ? 0 : 10 + Math.floor(rnd() * 30), rnd() < 0.2 ? 0 : 10 + Math.floor(rnd() * 60)]
    const [by, key] = [pick(['persons', 'units', 'area'] as const), pick(['landlord', 'selfUse', 'meter'] as const)]
    // Im Verhältnis der Zähler verteilt die Abrechnung nur, wenn alle ihre Einheiten einen haben.
    if (key === 'meter') for (const x of flats) if (x.kind !== 'out') Object.assign(x, { use: x.use ?? 10 + Math.floor(rnd() * 40), elsewhere: false, room: false })
    const sharing = flats.filter((f, k) => !(f.room && by === 'units') && (k === 0 || rnd() < 0.5))
    const all = sum(flats.map((f) => f.use ?? 0)) + garden + yard + rest
    if (all === 0) continue
    const units = [...flats.map((f) => unit(f.id, { areaM2: f.area, ...over(f.kind), ...(f.room ? { parentUnitId: 'F' } : {}) })), ...(flats.some((f) => f.room) ? [unit('F', { areaM2: sum(flats.filter((f) => f.room).map((f) => f.area)) })] : [])]
    const s = house(units, flats.flatMap((f) => held(f.kind).map((t) => tenancy(f.id, t))),
      cost({ ...WATER, meterRest: { referenceMeterId: 'H', behindMeterIds: flats.flatMap((f) => (f.use === null ? [] : [`m${f.id}`])), key, unitIds: null, subMeters: [{ meterId: 'S', target: { key: by, unitIds: sharing.map((f) => f.id) } }, { meterId: 'Y', target: 'landlord' }] } }),
      [yearly('H', null, all), yearly('S', null, garden), yearly('Y', null, yard), ...flats.flatMap((f) => (f.use === null ? (f.elsewhere ? [yearly(`m${f.id}`, f.id, 25)] : []) : [yearly(`m${f.id}`, f.id, f.use)]))])
    // Eine ungenannte Einheit außerhalb hängt vielleicht gar nicht hinter dem gewählten Bezugszähler; im Verhältnis der Zähler tragen alle mit Messwert.
    const counted = flats.filter((f) => f.kind !== 'out' || f.use !== null || sharing.includes(f))
    const lacking = counted.filter((f) => f.use === null && !f.elsewhere)
    const metered = sum(flats.map((f) => f.use ?? 0))
    const areaOf = (list: typeof flats): number => sum(list.map((x) => x.area))
    const size = (f: (typeof flats)[number]): number => (by === 'area' ? f.area : 1)
    for (const [what, more, days] of [['Jahr', {}, [181 / 365, 184 / 365]], ['Kauf', BOUGHT, [0, 1]], ['Verkauf', SOLD, [1, 0]]] as const) {
      const halves = [0, 1] as const
      const lived = (f: (typeof flats)[number]): number => f.area * sum(halves.map((h) => (KINDS[f.kind][h] === 'l' ? 0 : days[h])))
      const livedAll = sum(lacking.map(lived))
      const outside = (h: 0 | 1): typeof flats => sharing.filter((x) => KINDS[x.kind][h] === 'a')
      const pooled = sum(halves.map((h) => days[h] * (1 - areaOf(outside(h)) / areaOf(sharing)))) / sum(halves.map((h) => days[h] * (sharing.length - outside(h).length)))
      // Der Teil einer Einheit an der Position in Halbjahr `h`
      const part = (f: (typeof flats)[number], h: 0 | 1): number => {
        const away = outside(h)
        const here = sharing.filter((x) => !away.includes(x))
        const ofGarden = !sharing.includes(f) ? 0 : away.includes(f) ? f.area / areaOf(sharing) : by === 'persons' ? pooled : ((1 - areaOf(away) / areaOf(sharing)) * size(f)) / sum(here.map(size))
        const ofRest = key === 'meter' ? 0 : livedAll > 0 ? (lacking.includes(f) && KINDS[f.kind][h] !== 'l' ? f.area / livedAll : 0) : counted.includes(f) ? f.area / areaOf(counted) : 0
        // Der eigene Zähler ist am 30.06. bei der Hälfte abgelesen, alles andere geht nach Tagen.
        const read = (what === 'Jahr' ? 0.5 : days[h]) * (f.use ?? 0) * (key === 'meter' ? 1 + rest / metered : 1)
        return (120000 * (read + days[h] * (garden * ofGarden + (yard * f.area) / areaOf(flats) + rest * ofRest))) / all
      }
      const having = (list: typeof flats, who: string): number => sum(list.flatMap((f) => halves.map((h) => (who.includes(KINDS[f.kind][h]) ? part(f, h) : 0))))
      const [own, cheap] = [having(flats, 'e'), having(flats.filter((f) => f.cheap), 'ma')]
      // Bis zu fünf Mietverhältnisse, jedes auf volle Cent gebucht und auf ein halbes Jahr hochgerechnet: bis zu vier Cent
      const [got, want] = [split(s, flats.filter((f) => f.cheap).map((f) => f.id), more), [own, cheap, 120000 - own - cheap]]
      assert.ok(got.every((x, k) => Math.abs(x - (want[k] ?? 0)) <= 4), `${got} statt ${want}: Fall ${i}, ${what}, ${JSON.stringify({ flats, garden, yard, rest, by, key, sharing: sharing.map((f) => f.id) })}`)
    }
    if (flats.some((f) => KINDS[f.kind].includes('e'))) {
      if (yard > 0 && lacking.length > 0) seen.yard++
      if (flats.some((f) => f.elsewhere)) seen.elsewhere++
      if (garden > 0 && sharing.some((f) => KINDS[f.kind].includes('a'))) seen.outside++
      if (flats.some((f) => f.room)) seen.rooms++
      if (key === 'meter' && rest > 0 && flats.some((f) => f.use !== null && KINDS[f.kind].includes('a'))) seen.byMeter++
      if (key !== 'meter' && rest > 0 && counted.length < flats.length) seen.apart++
      if (key === 'selfUse' && rest > 0 && lacking.some((f) => KINDS[f.kind].includes('l'))) seen.ownRest++
    }
  }
  assert.ok(Object.values(seen).every((x) => x > 10), JSON.stringify(seen))
})

test('Rest des Hauptzählers, einer Einheit fehlen Messwert und Fläche: Sie zählt mit der durchschnittlichen Fläche der übrigen (#1605, #1613)', () => {
  // Hauptzähler 120 m³ (10 € je m³), A 40 m³. S (selbst genutzt, 50 m²) und U haben keinen Zähler: Der Rest, 800 €, gehört je zur Hälfte S und U.
  const s = (u: Partial<SnapshotUnit>, own: Partial<SnapshotUnit> = {}, others: SnapshotUnit[] = [], start = '2020-01-01') => house([unit('A'), unit('U', { areaM2: 0, ...u }), unit('S', { ...OWN, ...own }), ...others],
    [tenancy('A'), tenancy('U', { start }), ...others.map((x) => tenancy(x.id))], cost(WATER), [yearly('H', null, 120), yearly('mA', 'A', 40)])
  const hint = /Für U fehlt die Fläche/
  for (const more of [{}, BOUGHT]) for (const [what, u] of Object.entries({ vermietet: {}, außerhalb: { participates: false } })) {
    near(split(s(u), [], more), [40000, 0, 80000], what)
    near(split(s(u), ['U'], more), [40000, 40000, 40000], `${what}, unentgeltlich`)
    assert.match(stepsOf(s(u), more), hint, what)
    // Mit eingetragener Fläche fällt nur der Hinweis weg.
    near(split(s({ ...u, areaM2: 50 }), [], more), [40000, 0, 80000], `${what}, mit Fläche`)
    assert.doesNotMatch(stepsOf(s({ ...u, areaM2: 50 }), more), hint, `${what}, mit Fläche`)
  }
  // S 30 m², C 60 m²: U zählt mit 45 m². S 800 € × 30/135 = 177,78 €.
  near(split(s({}, { areaM2: 30 }, [unit('C', { areaM2: 60 })]), []), [17778, 0, 102222], 'Durchschnitt aus zweien')
  // Allen vermieteten fehlt die Fläche: je ein Drittel. Fehlt sie jedem, ebenso.
  near(split(s({}, {}, [unit('C', { areaM2: 0 })]), []), [26667, 0, 93333], 'alle vermieteten ohne Fläche')
  near(split(s({}, { areaM2: 0 }, [unit('C', { areaM2: 0 })]), []), [26667, 0, 93333], 'niemand mit Fläche')
  // U bis 30.06. selbst genutzt: 365 Tage von S und 181 von U sind privat, 184 nicht: 800 € × 546/730 = 598,36 €.
  near(split(s(from('2025-07-01', 'vermietet', 'eigen'), {}, [], '2025-07-01'), []), [59836, 0, 60164], 'zeitweise selbst genutzt')
  // Fehlt die Fläche nur der eigenen Wohnung, gilt dasselbe für sie, auch im Kaufjahr und bei Verkauf.
  const bare = s({ areaM2: 50 }, { areaM2: 0 })
  for (const more of [{}, BOUGHT, SOLD]) {
    near(split(bare, [], more), [40000, 0, 80000], 'eigene Wohnung ohne Fläche')
    assert.match(stepsOf(bare, more), /Für S fehlt die Fläche, .* nach den fehlenden Tagen gewichtet wie in der Abrechnung\./)
    assert.doesNotMatch(stepsOf(bare, more), /nicht aufteilbar/)
  }
  // Der Durchschnitt zählt je fehlendem Tag: C (60 m²) erst ab 01.07. bewohnt, also 184 Tage, U (30 m²) 365: (60 × 184 + 30 × 365) / 549 = 40,05 m².
  // S 800 € × 40,05 × 365 / (40,05 × 365 + 21.990) = 319,47 €.
  const weighted = house([unit('A'), unit('U', { areaM2: 30 }), unit('S', { ...OWN, areaM2: 0 }), unit('C', { areaM2: 60 })], [tenancy('A'), tenancy('U'), tenancy('C', { start: '2025-07-01' })], cost(WATER), [yearly('H', null, 120), yearly('mA', 'A', 40)])
  near(split(weighted, []), [31947, 0, 88053], 'nach fehlenden Tagen gewichtet')
})

test('Kauf im Jahr mit verteiltem Rest des Hauptzählers, niemand außerhalb: Ein Cent aus dem Runden ist kein Hinweis auf eine Wohnung außerhalb (#1601)', () => {
  let cheap = 0
  for (const seed of [1, 2, 4, 7, 10, 183]) {
    const { stock, options } = branchCase('Kauf und Verkauf mit verteiltem Rest des Hauptzählers', seed)
    assert.ok(stock.units.every((u) => (u.participates || u.selfUsed) && !(u.usageChanges ?? []).some((x) => x.usage === 'ausgenommen')), `Startwert ${seed}: niemand außerhalb`)
    for (const year of [2024, 2025, 2026, 2027, 2028]) for (const item of taxReportFor(stock, 'objekt-1', year, undefined, { asOf: options.asOf }).expenses.items) {
      const lines = item.steps.map((x) => String(x.value))
      if (lines.some((x) => x.includes('Anteil') && x.includes('laut Abrechnung ×'))) cheap++
      assert.deepEqual(lines.filter((x) => x.includes(' € statt ') || x.includes('legt auch Kosten einer Wohnung um')), [], `Startwert ${seed}, ${year}, ${item.costItemId}`)
    }
  }
  assert.ok(cheap > 5, `nur ${cheap} Positionen mit Kürzung`)
})

test('Nach Personen ohne Personenzahl: Die Fläche gilt nur für gekürzte Mietverhältnisse und senkt die Kürzung nie (#1617)', () => {
  // 1.200 €, A und B je 50 m², A zwei Personen, B 0.
  const s = (b: Partial<SnapshotTenancy> = {}): SnapshotSource => house([unit('A'), unit('B')], [tenancy('A', { persons: 2 }), tenancy('B', { persons: 0, ...b })], cost({ key: 'persons' }))
  near(split(s(), ['A']), [0, 120000, 0], 'B gewöhnlich vermietet: A behält den Teil laut Abrechnung')
  near(split(s(), ['B']), [0, 60000, 60000], 'B unentgeltlich: nach Fläche')
  near(split(s(), ['A', 'B']), [0, 120000, 0], 'beide: zusammen die ganze Position')
  // Bis 30.06. eine Person, danach 0: Das ist eine Angabe. B 181 von 730 + 181 Personentagen, 238,42 €.
  near(split(s({ personHistory: [{ from: '2010-01-01', persons: 1 }, { from: '2025-07-01', persons: 0 }] }), ['B']), [0, 23842, 96158], 'im Jahr auf 0 geändert')
  // Mieterwechsel in B am 01.07.: Dem ersten fehlt die Zahl, nach Fläche 1.200 € × 1/2 × 181/365 = 297,53 €. Die übrigen 902,47 € teilen A (730 Personentage)
  // und der zweite (184): 181,68 €, zusammen 479,21 €. Laut Abrechnung wären es 1.200 € × 184/914 = 241,58 €.
  const change = house([unit('A'), unit('B')], [tenancy('A', { persons: 2 }), tenancy('B', { persons: 0, end: '2025-06-30' }), tenancy('B', { id: 'b2', tenantName: 'b2', start: '2025-07-01' })], cost({ key: 'persons' }))
  near(split(change, ['B']), [0, 47921, 72079], 'Mieterwechsel')
  // C (200 m², eine Person) zahlt nichts, B (100 m², 0 Personen) 40 %. Nach Fläche wären es 400 € × 60 % + 800 € = 1.040 €, laut Abrechnung 1.200 €: Dabei bleibt es.
  const paid = house([unit('B', { areaM2: 100 }), unit('C', { areaM2: 200 })], [tenancy('B', { persons: 0, baseRents: [{ from: '2010-01', monthlyCents: 4e11 }] }), tenancy('C')], cost({ key: 'persons' }))
  near(split(paid, ['B', 'C']), [0, 120000, 0], 'B zahlt 40 %')
  // Je 50 m²: A unentgeltlich mit 0 Personen, B zahlt 40 % mit einer, C gewöhnlich vermietet mit 0. A 400 €, B 800 € × 60 %. Zählte auch C nach Fläche, bliebe B nur 400 €: 640 €, weniger als die 720 € laut Abrechnung.
  const three = house([unit('A'), unit('B'), unit('C')], [tenancy('A', { persons: 0 }), tenancy('B', { baseRents: [{ from: '2010-01', monthlyCents: 4e11 }] }), tenancy('C', { persons: 0 })], cost({ key: 'persons' }))
  near(split(three, ['A', 'B']), [0, 88000, 32000], 'C gewöhnlich vermietet ohne Personenzahl')
  // Bis 30.06. S (50 m²) selbst genutzt mit 9 Personen, D (200 m²) mit einer; danach beide vermietet mit 0. A 50 m², unentgeltlich, das ganze Jahr 0.
  // 595,07 €: 9/10 privat, 535,56 €; A bekäme nach Fläche 99,18 €, übrig sind 59,51 €. 604,93 € danach hat niemand Personen: A 50/300, 100,82 €.
  const s2 = unit('S', { selfPersons: 9, usageChanges: [{ from: '2000-01-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' }] })
  const d = [tenancy('D', { end: HALF }), tenancy('D', { id: 'd2', tenantName: 'd2', start: '2025-07-01', persons: 0 })]
  const idle = house([unit('A'), s2, unit('D', { areaM2: 200 })], [tenancy('A', { persons: 0 }), tenancy('S', { start: '2025-07-01', persons: 0 }), ...d], cost({ key: 'persons' }))
  near(split(idle, ['A']), [53556, 16033, 50411], 'Tage ohne Personen bleiben unberührt')
  // Umgekehrt, C zahlt 40 %, B nichts: 400 € + 800 € × 60 % = 880 € statt 720 €.
  const other = house([unit('B', { areaM2: 100 }), unit('C', { areaM2: 200 })], [tenancy('B', { persons: 0 }), tenancy('C', { baseRents: [{ from: '2010-01', monthlyCents: 4e11 }] })], cost({ key: 'persons' }))
  near(split(other, ['B', 'C']), [0, 88000, 32000], 'C zahlt 40 %')
})

test('Invariante: Fehlt eine Personenzahl, ist die Kürzung nie kleiner als nach den Anteilen der Abrechnung, und ohne eine solche verbilligte Wohnung genau so groß (#1617)', () => {
  const seen = { more: 0, same: 0, kept: 0 }
  for (let seed = 1; seed <= 300; seed++) {
    const rnd = makeRng(seed * 104729 + 1617)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const homes = Array.from({ length: int(2, 5) }, (_, i) => ({ id: `W${i}`, areaM2: int(20, 150), persons: rnd() < 0.4 ? 0 : int(1, 4), cheap: rnd() < 0.6, paid: int(0, 49), start: rnd() < 0.3 ? `2025-0${int(2, 9)}-01` : '2010-01-01' }))
    const local = [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }]
    // Eine gewöhnlich vermietete Wohnung mit Person das ganze Jahr: So misst der Schlüssel an jedem Tag etwas.
    const s = house([unit('N'), ...homes.map((x) => unit(x.id, { areaM2: x.areaM2, ...(x.cheap ? { localRents: local } : {}) }))],
      [tenancy('N'), ...homes.map((x) => tenancy(x.id, { persons: x.persons, start: x.start, baseRents: [{ from: '2010-01', monthlyCents: x.paid * 1e10 }] }))], cost({ key: 'persons', amountCents: int(10000, 900000) }))
    const report = taxReport(snapshotOf(s, YEAR))
    const item = report.expenses.items.find((x) => x.costItemId === 'p') ?? assert.fail('Position fehlt')
    const statements = computeSettlement(snapshotOf(s, YEAR)).statements
    // Ohne die Regel: Anteil laut Abrechnung × (1 − Quote), je Mietverhältnis
    const billed = (report.cheapRent?.units ?? []).flatMap((u) => u.tenancies).filter((t) => t.verdict === 'split')
      .reduce((a, t) => a + (statements.find((x) => x.tenancyId === t.tenancyId)?.rows.find((r) => r.costItemId === 'p')?.shareCents ?? 0) * (1 - (t.quotePercent ?? 100) / 100), 0)
    const got = item.gratuitousCents ?? 0
    const slack = 5 + item.amountCents * 0.0002
    const lacking = homes.some((x) => x.cheap && x.persons === 0)
    assert.ok(got >= billed - slack, `Startwert ${seed}: ${got} unter ${billed}, ${JSON.stringify(homes)}`)
    if (!lacking) { assert.ok(Math.abs(got - billed) <= slack, `Startwert ${seed}: ${got} statt ${billed}, ${JSON.stringify(homes)}`); seen.same++ } else if (got > billed + slack) seen.more++
    else seen.kept++
  }
  assert.ok(seen.more > 80 && seen.same > 80 && seen.kept > 0, JSON.stringify(seen))
})
