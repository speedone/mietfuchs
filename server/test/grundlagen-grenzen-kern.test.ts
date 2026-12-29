// Grundlagen der Abrechnung vor ihrem Umzug in den Kontext (#1344, Vorbereitung; #1340): gebaute Fälle zu Zweigen, die weder
// die Bestände des Vergleichs noch die mitgeschriebenen Aufrufe noch ein vorhandener Test erreichen. Gemessen mit der
// Abdeckung von V8 (server/testing/kernelCoverage.ts) über die Zeilen, die Schritt 7 verschiebt; welche Zweige unerreichbar
// sind, steht mit Beleg im Plan zu Schritt 7 in den Notizen zum Umbau.
import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, consumptionOverview, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotMeter, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const meter = (id: string, unitId: string | null, over: Partial<SnapshotMeter> = {}): SnapshotMeter => ({ id, unitId, type: 'kaltwasser', ...over })
const used = (meterId: string, amount: number): SnapshotReading[] => [{ meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-12-31', value: amount }]
const water: SnapshotCostItem = { id: 'w', period: calendarPeriod(2025), category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 120000, key: 'meter', meterType: 'kaltwasser' }
const source = (s: Partial<SnapshotSource>): SnapshotSource => ({ units: [], tenancies: [], costItems: [water], meters: [], readings: [], payments: [], closedSettlements: [], ...s })
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf(source(s), 2025))
const part = (s: ComputedSettlement, reason: string): number => s.landlord.rows.reduce((a, r) => a + (r.landlordParts ?? []).reduce((b, p) => b + (p.reason === reason ? p.cents : 0), 0), 0)

const SELF = { participates: false, selfUsed: true, selfPersons: 1 }

test('Rest am Hauptzähler: Eigenanteil ist er für die Tage ohne Messwert, an denen in den Einheiten ohne Zähler kein Mieter wohnt (#1469)', () => {
  // Hauptzähler 100 m³, Wohnung a misst 40 m³, Wasser 1.200 €: a 480 €, der Rest von 60 m³ sind 720 €. x und y haben keinen Zähler.
  const rest = (x: SnapshotUnit, y: SnapshotUnit, more: SnapshotTenancy[] = []): number[] => {
    const s = settle({ units: [unit('a'), x, y], tenancies: [tenancy('A', 'a'), ...more], meters: [meter('hz', null), meter('za', 'a')], readings: [...used('hz', 100), ...used('za', 40)] })
    assert.equal(s.statements.find((st) => st.tenancyId === 'A')?.totalShareCents, 48000)
    return [part(s, 'selfUse'), part(s, 'mainMeterRest')]
  }
  // Beide das ganze Jahr selbstgenutzt: der ganze Rest ist Eigenanteil.
  assert.deepEqual(rest(unit('x', SELF), unit('y', SELF)), [72000, 0])
  // x bis 30.06. selbstgenutzt, y erst ab 01.07.: In der übrigen Zeit wohnt niemand dort, der Rest ist eigener Verbrauch. Wohnt
  // in x danach ein Mieter (184 Tage), sind 365 von 549 Tagen eigene: 720 € × 365/549 = 478,69 €.
  const later = unit('y', { participates: false, selfUsed: false, selfPersons: 1, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })
  const until = (from: string): SnapshotUnit => unit('x', { ...SELF, usageChanges: [{ from, usage: 'ausgenommen' }] })
  assert.deepEqual(rest(until('2025-07-01'), later), [72000, 0])
  assert.deepEqual(rest(until('2025-07-01'), later, [tenancy('X', 'x', { start: '2025-07-01' })]), [47869, 24131])
  // x bis 30.09., y ab 01.07., Mieter in x ab 01.10. (92 Tage): 273 + 184 von 549 Tagen, 720 € × 457/549 = 599,34 €.
  assert.deepEqual(rest(until('2025-10-01'), later, [tenancy('X', 'x', { start: '2025-10-01' })]), [59934, 12066])
})

const overview = (readings: SnapshotReading[], name = 'Strom') =>
  consumptionOverview(snapshotOf(source({ units: [unit('a')], tenancies: [tenancy('A', 'a')], costItems: [], meters: [meter('z', 'a', { type: 'strom', name })], readings }), 2025), { asOf: '2026-03-01' })
const codesOf = (readings: SnapshotReading[]): string[] => (overview(readings)[0]?.notices ?? assert.fail('keine Zeile')).map((n) => n.code)
const two = (date: string, value: number, lowValue: number): SnapshotReading => ({ meterId: 'z', date, value, lowValue })

test('Verbrauchsübersicht, Zähler mit zwei Tarifen: Der Hinweis auf vertauschte Stände steht neben anderen, nicht neben dem negativen Verbrauch', () => {
  // Summe 100 auf 110, NT 60 auf 80: HT läuft von 40 auf 30 rückwärts, die Summe nicht.
  assert.deepEqual(codesOf([two('2024-12-31', 100, 60), two('2025-12-31', 110, 80)]), ['meter.tariff-negative'])
  // Dazu zwei verschiedene Stände am 30.06.: beide Hinweise.
  assert.deepEqual(codesOf([two('2024-12-31', 100, 60), two('2025-06-30', 110, 80), two('2025-06-30', 112, 81), two('2025-12-31', 120, 85)]), ['meter.same-day', 'meter.tariff-negative'])
  // Läuft auch die Summe rückwärts (100 auf 90), sagt das der Hinweis zum negativen Verbrauch; der zu den Tarifen entfällt.
  assert.deepEqual(codesOf([two('2024-12-31', 100, 60), two('2025-12-31', 90, 80)]), ['meter.negative'])
})

test('Verbrauchsübersicht: Ein Zähler ohne Namen heißt im Hinweis zur Ablesung in der Zukunft „ohne Namen“', () => {
  // Stichtag 01.03.2026, abgelesen am 30.06.2026.
  const [row = assert.fail('keine Zeile')] = overview([{ meterId: 'z', date: '2024-12-31', value: 100 }, { meterId: 'z', date: '2026-06-30', value: 200 }], '')
  const future = row.notices?.find((n) => n.code === 'meter.reading-future') ?? assert.fail('Hinweis fehlt')
  assert.match(future.text, /^Zähler „ohne Namen“: Die Ablesung vom 30\.06\.2026 liegt in der Zukunft\./)
})
