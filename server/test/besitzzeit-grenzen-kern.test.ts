// Grenzfälle der Besitzzeit bei Kauf oder Verkauf im Jahr (#1340, #1343; Regeln in server/src/ownedWindow.ts, die Menge je
// Schlüssel in calc.ts `keyUsageOf`): je ein gebauter Fall zu einer Stelle, an der ein kleiner Fehler (eine Grenze daneben,
// vertauschte Bedingung, falscher Rückfallwert) bisher von keinem Test und keinem Vergleichslauf bemerkt wurde. Gefunden mit
// scripts/kern-fangquote.mjs; die Liste der Stellen und was gleichwertig ist, steht in den Notizen zum Umbau.
//
// Jeder Sollwert ist von Hand hergeleitet, der Rechenweg steht am Fall. **Die Regel dahinter** (ownedWindow.ts): Es wird nicht
// neu verteilt. Jeder Empfänger der Abrechnung des Jahres (Mieter, Leerstand, Eigennutzung …) zählt mit dem Teil seiner Menge,
// der in die Besitzzeit fällt; der Anteil eines Mieters an der ganzen Position ist sein Teil durch die Summe aller Teile.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReport, taxReportFor } from '../src/calc.ts'
import { propertyReturnOf } from '../src/propertyReturn.ts'
import { costDays, monthFactor, ownedShares, vacantRanges, type KeyUsage, type OwnedShareInput } from '../src/ownedWindow.ts'
import { snapshotFor, type SnapshotCostItem, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import type { LandlordPart, TaxReport } from '../../shared/types.ts'
import { selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'

type TaxSource = Parameters<typeof snapshotFor>[0]
type Tenancy = TaxSource['tenancies'][number]
type Unit = TaxSource['units'][number]
type Item = TaxSource['costItems'][number]
type Owned = { bought?: string; sold?: string }
type Range = { from: string; to: string }

const H = 'h'
const YEAR = 2026
// 2026 hat 365 Tage; vom 01.07. bis 31.12. sind es 184, vom 01.01. bis 30.06. 181.
const WHOLE: Range = { from: '2026-01-01', to: '2026-12-31' }
const SECOND_HALF: Range = { from: '2026-07-01', to: '2026-12-31' }
// Kein Tag im Besitz: verkauft vor dem Jahr.
const NO_DAY: Range = { from: '2026-01-01', to: '2025-12-31' }

const tenancy = (id: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: `u${id}`, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {},
  baseRents: [{ from: '2024-01', monthlyCents: 20000 }], ...over,
})
const unit = (id: string, over: Partial<Unit> = {}): Unit => ({ id, propertyId: H, name: id, areaM2: 50, participates: true, localRents: [], ...over })
const item = (id: string, over: Partial<Item>): Item => ({ id, propertyId: H, period: calendarPeriod(YEAR), category: 'Gartenpflege', description: id, amountCents: 1200000, key: 'area', ...over })
// Die ortsübliche Miete der ersten Wohnung ist so hoch, dass ihr Mieter weit unter der Grenze liegt: Er ist der verbilligte.
const LOCAL_RENT = { from: '2020-01', monthlyCents: 1000000, source: 'Mietspiegel', sourceDate: '2024-01-01' }
const stock = (tenancies: Tenancy[], costItems: Item[], more: Unit[] = [], over: Partial<TaxSource> = {}): TaxSource => ({
  properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null }],
  // Eine Wohnung aus `more` ersetzt die gleichnamige eines Mietverhältnisses.
  units: [...tenancies.map((t, i) => unit(t.unitId, i === 0 ? { localRents: [LOCAL_RENT] } : {})).filter((u) => !more.some((m) => m.id === u.id)), ...more],
  tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [], ...over,
})
const withOwned = (s: TaxSource, o: Owned): TaxSource => ({
  ...s, properties: (s.properties ?? []).map((p) => ({ ...p, ...(o.bought ? { ownershipTransferOn: o.bought } : {}), ...(o.sold ? { archivedOn: o.sold, archiveReason: 'verkauft' as const } : {}) })),
})
const report = (s: TaxSource, o: Owned = {}): TaxReport => taxReportFor(withOwned(s, o), H, YEAR)
const cheapTenancy = (r: TaxReport) => r.cheapRent?.units[0]?.tenancies[0] ?? assert.fail('keine Quote')
// Der Anteil des verbilligten Mieters an einer Position in der Besitzzeit, wie ihn der Rechenweg der Steuer nennt (ganze Cent).
function shareOf(r: TaxReport, costItemId: string): number {
  const entry = r.expenses.items.find((i) => i.costItemId === costItemId) ?? assert.fail(`Position ${costItemId} fehlt`)
  const found = entry.steps.flatMap((x) => [...x.value.matchAll(/^(-?[\d.]+,\d\d) € Anteil .* laut Abrechnung/g)])
  const text = found[0]?.[1] ?? assert.fail(`Position ${costItemId}: kein Anteil laut Abrechnung in ${JSON.stringify(entry.steps)}`)
  assert.equal(found.length, 1, `Position ${costItemId}: genau ein Anteil`)
  return Math.round(Number(text.replace(/\./g, '').replace(',', '.')) * 100)
}
const near = (a: number, b: number, slack: number, where: string): void => assert.ok(Math.abs(a - b) <= slack, `${where}: ${a} statt ${b} (± ${slack})`)

// ---------- ownedShares unmittelbar: Anteile laut Abrechnung hinein, Anteile in der Besitzzeit heraus ----------

const daysOf = (r: Range): number => (Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86400000 + 1
// Jeder Tag zählt gleich (Fläche, Einheiten, feste Personenzahl).
const BY_DAYS: KeyUsage = { byDays: true, amount: () => 0, outside: () => 0, unassigned: () => 0, noDevices: () => 0, mainRest: () => 0, ownRest: () => 0, missing: () => false, hasMain: false, measure: daysOf }
// Eine Menge je Wohnung und Tag (Verbrauch): `rateOf` nennt, was ein Tag der Wohnung zählt.
const byRate = (rateOf: (unitId: string, day: string) => number): KeyUsage => ({
  ...BY_DAYS, byDays: false,
  amount: (u, ranges) => ranges.reduce((a, r) => {
    let sum = 0
    for (let ms = Date.parse(`${r.from}T00:00:00Z`); ms <= Date.parse(`${r.to}T00:00:00Z`); ms += 86400000) sum += rateOf(u.id, new Date(ms).toISOString().slice(0, 10))
    return a + sum
  }, 0),
})
type Direct = { tenancies: Tenancy[]; more?: Unit[]; item?: Partial<Item>; shares: Record<string, number>; landlord?: LandlordPart[]; usage?: KeyUsage; owned?: Range; without?: string[] }
function sharesIn(d: Direct): Record<string, number> {
  const snap = snapshotFor(stock(d.tenancies, [item('p', d.item ?? {})], d.more), H, calendarYearPeriod(YEAR))
  const input: OwnedShareInput = {
    item: snap.costItems.find((c) => c.id === 'p') ?? assert.fail('Position fehlt'), year: WHOLE, owned: d.owned ?? SECOND_HALF,
    units: snap.units.filter((u) => !(d.without ?? []).includes(u.id)), tenancies: snap.tenancies, usage: d.usage ?? BY_DAYS,
    shares: new Map(Object.entries(d.shares)), landlord: d.landlord ?? [],
  }
  return Object.fromEntries(ownedShares(input) ?? [])
}
const nearAll = (got: Record<string, number>, want: Record<string, number>, where: string): void => {
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort(), where)
  for (const [id, cents] of Object.entries(want)) near(got[id] ?? NaN, cents, 1e-6, `${where}, ${id}`)
}

// A wohnt das ganze Jahr, B zieht am 01.10. ein (92 Tage, alle in der Besitzzeit). Kauf am 01.07.
const A = tenancy('A')
const B_LATE = tenancy('B', { start: '2026-10-01' })

test('Einzelbeträge: Ein Leistungszeitraum ganz außerhalb der Besitzzeit sagt nichts über sie, es bleibt beim Jahr', () => {
  // Heizkosten Januar bis März, gekauft am 01.07.: A 60 €, B 30 €. A zählt mit 184 von 365 Tagen des Jahres (30,2466 €), B ganz
  // (30 €). Anteil A = 90 € × 30,2466 / 60,2466, der Rest B.
  const partA = 6000 * 184 / 365
  const want = { A: 9000 * partA / (partA + 3000), B: 9000 * 3000 / (partA + 3000) }
  const amounts = (service: Partial<Item>) => sharesIn({ tenancies: [A, B_LATE], item: { key: 'amounts', tenancyAmounts: { A: 6000, B: 3000 }, amountCents: 9000, ...service }, shares: { A: 6000, B: 3000 } })
  nearAll(amounts({}), want, 'ohne Leistungszeitraum')
  nearAll(amounts({ serviceFrom: '2026-01-01', serviceTo: '2026-03-31' }), want, 'Januar bis März')
  // Ganz vor dem Jahr: ebenso das Jahr.
  nearAll(amounts({ serviceFrom: '2025-10-01', serviceTo: '2025-12-31' }), want, 'im Vorjahr')
  // Gegenprobe, liegt er in der Besitzzeit, gilt er: Oktober bis Dezember, beide wohnen dort ganz, jeder behält seinen Anteil.
  nearAll(amounts({ serviceFrom: '2026-10-01', serviceTo: '2026-12-31' }), { A: 6000, B: 3000 }, 'Oktober bis Dezember')
})

test('Kein Tag im Besitz: kein Anteil und keine Umlagen in der Quote', () => {
  // Verkauft vor dem Jahr. Die Steuer fragt dann gar nicht erst (Quote des letzten Jahres im Besitz); gefragt, ist die Antwort 0.
  assert.deepEqual(sharesIn({ tenancies: [A, B_LATE], shares: { A: 6000, B: 3000 }, landlord: [{ reason: 'vacancy', cents: 3000 }], owned: NO_DAY }), { A: 0, B: 0 })
  const [a] = snapshotFor(stock([A], []), H, calendarYearPeriod(YEAR)).tenancies
  assert.ok(a)
  assert.equal(monthFactor(a, {}, WHOLE, NO_DAY), 0)
  // Gegenprobe: sechs von zwölf Monaten.
  assert.equal(monthFactor(a, {}, WHOLE, SECOND_HALF), 0.5)
})

test('Ein Mietverhältnis ohne Kostentag im Jahr zählt in der Besitzzeit nicht mit, auch wenn ihm ein Anteil zugeschrieben ist (#1390)', () => {
  // C steht in einer Wohnung, die der Eigentümer das ganze Jahr selbst nutzt: kein vermieteter Tag, kein Kostentag. A allein
  // trägt in der Besitzzeit, also die ganze Position (90 €), gleich was bei C steht.
  const self = unit('uC', { participates: false, selfUsed: true, selfPersons: 1 })
  const C = tenancy('C', { unitId: 'uC' })
  const usage = byRate(() => 1)
  // Gegenprobe, vermietet zählt C wie A: Jeder behält seinen Anteil.
  nearAll(sharesIn({ tenancies: [A, C], shares: { A: 6000, C: 3000 }, usage }), { A: 6000, C: 3000 }, 'vermietet')
  nearAll(sharesIn({ tenancies: [A, C], more: [self], shares: { A: 6000, C: 3000 }, usage }), { A: 9000, C: 0 }, 'selbstgenutzt')
  const snap = snapshotFor(stock([A, C], [], [self]), H, calendarYearPeriod(YEAR))
  const inSelf = snap.tenancies.find((t) => t.id === 'C') ?? assert.fail('C fehlt')
  assert.equal(costDays(inSelf, snap.units.find((u) => u.id === 'uC'), WHOLE), null)
})

// Ein Zähler, der im ersten Halbjahr rückwärts läuft (falsche Zwischenablesung): −5 bis zum 30.06., +10 danach, im Jahr also 5.
const BACKWARDS = (day: string): number => (day < '2026-07-01' ? -5 / 181 : 10 / 184)

test('Mehr als das Ganze trägt kein Mieter: Liegt in der Besitzzeit mehr Menge als im Jahr, zählt er ganz, nicht doppelt', () => {
  // A und B je 60 € nach Verbrauch. A: 10 in der Besitzzeit bei 5 im Jahr, gedeckelt auf seinen ganzen Anteil (60 €). B gleichmäßig:
  // 184/365 von 60 € = 30,2466 €. Anteil A = 120 € × 60 / 90,2466.
  const partB = 6000 * 184 / 365
  const got = sharesIn({ tenancies: [A, tenancy('B')], shares: { A: 6000, B: 6000 }, usage: byRate((unitId, day) => (unitId === 'uA' ? BACKWARDS(day) : 1)) })
  nearAll(got, { A: 12000 * 6000 / (6000 + partB), B: 12000 * partB / (6000 + partB) }, 'rückwärts laufender Zähler')
})

test('Mehr als das Ganze zählt auch kein Leerstand; nur der Rest am Hauptzähler darf in der Besitzzeit größer sein als im Jahr', () => {
  // A 60 € nach Tagen (184/365 = 30,2466 €), dazu 60 € beim Vermieter für eine leere Wohnung mit dem rückwärts laufenden Zähler.
  const partA = 6000 * 184 / 365
  const empty = unit('uL')
  const usage = byRate((unitId, day) => (unitId === 'uL' ? BACKWARDS(day) : 1))
  // Leerstand: gedeckelt auf die ganzen 60 €. Anteil A = 120 € × 30,2466 / 90,2466.
  nearAll(sharesIn({ tenancies: [A], more: [empty], shares: { A: 6000 }, landlord: [{ reason: 'vacancy', cents: 6000 }], usage }), { A: 12000 * partA / (partA + 6000) }, 'Leerstand')
  // Der Rest am Hauptzähler ist eine Differenz (#1380): Misst er in der Besitzzeit doppelt so viel wie im Jahr, zählt er doppelt.
  const rest: KeyUsage = { ...usage, mainRest: (ranges) => ranges.reduce((a, r) => a + (r.from === SECOND_HALF.from ? 10 : 5), 0) }
  nearAll(sharesIn({ tenancies: [A], more: [empty], shares: { A: 6000 }, landlord: [{ reason: 'mainMeterRest', cents: 6000 }], usage: rest }), { A: 12000 * partA / (partA + 12000) }, 'Rest am Hauptzähler')
})

test('Mietverhältnis, dessen Wohnung es nicht mehr gibt: Es zählt mit seinen Tagen im Jahr', () => {
  // B (ab 01.10., 92 Tage, alle in der Besitzzeit) steht in einer gelöschten Wohnung und hat 30 €, A 60 € (184/365 = 30,2466 €).
  const partA = 6000 * 184 / 365
  for (const usage of [BY_DAYS, byRate(() => 1)]) {
    nearAll(sharesIn({ tenancies: [A, B_LATE], shares: { A: 6000, B: 3000 }, without: ['uB'], usage }), { A: 9000 * partA / (partA + 3000), B: 9000 * 3000 / (partA + 3000) }, 'ohne Wohnung')
  }
  const snap = snapshotFor(stock([A, B_LATE], []), H, calendarYearPeriod(YEAR))
  const late = snap.tenancies.find((t) => t.id === 'B') ?? assert.fail('B fehlt')
  assert.deepEqual(costDays(late, undefined, WHOLE), { from: '2026-10-01', to: '2026-12-31' })
  // Die leeren Tage ihrer Wohnung, solange es sie gibt: bis zum Einzug; ein Mietverhältnis ohne Kostentag (2025 beendet) ändert nichts.
  const gone = snapshotFor(stock([A, B_LATE, tenancy('X', { unitId: 'uB', start: '2024-01-01', end: '2025-12-31' })], []), H, calendarYearPeriod(YEAR))
  const flat = gone.units.find((u) => u.id === 'uB') ?? assert.fail('uB fehlt')
  assert.deepEqual(vacantRanges(flat, gone.tenancies, WHOLE, WHOLE), [{ from: '2026-01-01', to: '2026-09-30' }])
  assert.deepEqual(vacantRanges(flat, gone.tenancies, WHOLE, SECOND_HALF), [{ from: '2026-07-01', to: '2026-09-30' }])
})

test('Einzelbeträge für einen einzigen Tag in der Besitzzeit: Der Rest beim Vermieter zählt ganz', () => {
  // Rechnung für den 15.08.: A wird mit 50 € belastet, B bekommt 50 € gut, 30 € bleiben beim Vermieter. Der Tag liegt ganz in der
  // Besitzzeit, also zählt jeder Teil ganz, und die Anteile bleiben, wie sie sind. Zählte der Rest nur halb, wären es 100 € und −100 €.
  const got = sharesIn({
    tenancies: [A, tenancy('B')], item: { key: 'amounts', tenancyAmounts: { A: 5000, B: -5000 }, amountCents: 3000, serviceFrom: '2026-08-15', serviceTo: '2026-08-15' },
    shares: { A: 5000, B: -5000 }, landlord: [{ reason: 'amountsRest', cents: 3000 }],
  })
  nearAll(got, { A: 5000, B: -5000 }, 'ein Tag')
})

// ---------- Bestände mit Kauf am 01.07.: die Menge je Schlüssel (calc.ts `keyUsageOf`) ----------

const BOUGHT: Owned = { bought: '2026-07-01' }

test('Personenschlüssel: Ein Wechsel der Personenzahl am letzten Tag des Jahres zählt, der Anteil folgt den Personentagen', () => {
  // A: 2 Personen, am 31.12. sind es 4; B: 2 Personen. Wasser 738 € nach Personen. Personentage im Jahr: A 364 × 2 + 4 = 732,
  // B 730; in der Besitzzeit (184 Tage): A 183 × 2 + 4 = 370, B 368. Anteil A = 738 € × 370 / 738 = 370,00 €.
  // Nach Tagen statt Personentagen (184/365 für beide) bliebe es beim Anteil des Jahres, 738 € × 732 / 1462 = 369,50 €.
  const a = tenancy('A', { persons: 2, personHistory: [{ from: '2024-01-01', persons: 2 }, { from: '2026-12-31', persons: 4 }] })
  const b = tenancy('B', { persons: 2, personHistory: [{ from: '2024-01-01', persons: 2 }] })
  assert.equal(shareOf(report(stock([a, b], [item('p', { key: 'persons', amountCents: 73800 })]), BOUGHT), 'p'), 37000)
})

const waterMeters = (unitIds: string[]): TaxSource['meters'] => unitIds.map((u) => ({ id: `m${u}`, propertyId: H, name: u, unitId: u, type: 'kaltwasser' as const, unit: 'm³' }))
const reading = (meterId: string, date: string, value: number) => ({ id: `${meterId}-${date}`, meterId, date, value })
const WATER = item('w', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 120000 })

test('Nach Verbrauch: Ein Zählerstand, der zur Jahresmitte niedriger ist als am Anfang, gibt dem Mieter nicht mehr als seinen ganzen Anteil', () => {
  // A: 100 am 31.12., 95 am 30.06., 105 am 31.12. (5 m³ im Jahr, 10 m³ seit dem 30.06.); B: 5 m³ gleichmäßig. Wasser 1.200 €,
  // je 600 €. In der Besitzzeit zählt A ganz (600 €, nicht doppelt), B mit 184/365 (302,4658 €). Anteil A = 1.200 € × 600 / 902,4658
  // = 797,81 €. Doppelt gezählt wären es 1.200 € × 1.200 / 1.502,4658 = 958,42 €.
  const s = stock([tenancy('A'), tenancy('B')], [WATER], [], {
    meters: waterMeters(['uA', 'uB']),
    readings: [reading('muA', '2025-12-31', 100), reading('muA', '2026-06-30', 95), reading('muA', '2026-12-31', 105), reading('muB', '2025-12-31', 0), reading('muB', '2026-12-31', 5)],
  })
  assert.equal(shareOf(report(s, BOUGHT), 'w'), 79781)
})

// Eine Wohnung mit zwei gleich großen Zimmern; die Position gilt für A und Zimmer 1, Zimmer 2 liegt außerhalb der Basis.
// A wohnt das ganze Jahr, Zimmer 1 ist bis Ende September leer.
const ROOMS = [unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg' }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg' })]
const ROOM_TENANCIES = [tenancy('A'), tenancy('Z1', { start: '2026-10-01' }), tenancy('Z2')]

test('Nach Einheiten: Der Teil eines Zimmers außerhalb der Basis zählt in der Besitzzeit mit seinen Tagen', () => {
  // 1.200 € nach Wohneinheiten: A 600 €, die Wohnung mit Zimmern 600 €, je Zimmer 300 €; der Teil von Zimmer 2 bleibt beim
  // Vermieter (außerhalb). In der Besitzzeit: A 600 € × 184/365 = 302,47 €; Mieter Zimmer 1 (92 von 92 Tagen) 75,62 €; Leerstand
  // Zimmer 1 (92 von 273 leeren Tagen) 75,62 €; Zimmer 2 außerhalb 300 € × 184/365 = 151,23 €. Zusammen 604,93 € = 1.200 € × 184/365,
  // Anteil A = 1.200 € × 302,47 / 604,93 = 600,00 €. Zählte Zimmer 2 wie der Durchschnitt der Mieter, wären es 583,92 €.
  const s = stock(ROOM_TENANCIES, [item('e', { key: 'units', amountCents: 120000, participantUnitIds: ['uA', 'uZ1'] })], ROOMS)
  assert.equal(shareOf(report(s, BOUGHT), 'e'), 60000)
})

test('Nach Geräten: Vom Zimmer außerhalb der Basis zählt nur sein Teil an den Geräten der Wohnung, nicht sein eigenes Gerät', () => {
  // Rauchwarnmelder: A 2, die Wohnung mit Zimmern 2 (je Zimmer 1). 1.200 €: A 600 €, Zimmer 1 300 €, der Teil von Zimmer 2 (300 €)
  // außerhalb. Wie oben ist der Anteil von A in der Besitzzeit 600,00 €. Drei eigene Melder in Zimmer 2 seit dem 01.10. ändern
  // daran nichts: Das Zimmer nimmt nicht teil, seine Geräte stehen nicht in der Abrechnung. Zählten sie beim Teil außerhalb mit,
  // läge der in der Besitzzeit bei (184 + 276) / (365 + 276) statt 184/365, und A bekäme 542,55 €.
  const alarm = (id: string, unitId: string, quantity: number, installedOn = '2020-01-01'): NonNullable<TaxSource['equipment']>[number] =>
    ({ id, propertyId: H, unitId, kind: 'smokeAlarm', label: 'RWM', quantity, installedOn, removedOn: null, ownership: 'owned', responsible: 'landlord', tenantReimbursed: false })
  const devices = item('d', { key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten', amountCents: 120000, participantUnitIds: ['uA', 'uZ1'] })
  for (const own of [[], [alarm('e3', 'uZ2', 3, '2026-10-01')]]) {
    const s = stock(ROOM_TENANCIES, [devices], ROOMS, { equipment: [alarm('e1', 'uA', 2), alarm('e2', 'wg', 2), ...own] })
    assert.equal(shareOf(report(s, BOUGHT), 'd'), 60000, `${own.length} eigene Geräte im Zimmer außerhalb`)
  }
})

test('Nach Geräten: Ein Gerät ohne Einbaudatum zählt an jedem Tag, eines mit Einbau zur Jahresmitte erst ab dann', () => {
  // A: 2 Rauchwarnmelder ohne Einbaudatum (730 Gerätetage), B: 2 seit dem 01.07. (368). 1.200 €: A 797,81 €, B 402,19 €.
  // In der Besitzzeit ab 01.07. hat A 368 seiner 730 Gerätetage (402,19 €), B alle (402,19 €): Anteil A = 600,00 €.
  const alarm = (id: string, unitId: string, installedOn: string | null): NonNullable<TaxSource['equipment']>[number] =>
    ({ id, propertyId: H, unitId, kind: 'smokeAlarm', label: 'RWM', quantity: 2, installedOn, removedOn: null, ownership: 'owned', responsible: 'landlord', tenantReimbursed: false })
  const devices = item('d', { key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten', amountCents: 120000 })
  const s = stock([tenancy('A'), tenancy('B')], [devices], [], { equipment: [alarm('e1', 'uA', null), alarm('e2', 'uB', '2026-07-01')] })
  assert.equal(shareOf(report(s, BOUGHT), 'd'), 60000)
  // Ohne Kauf steht der Anteil des Jahres da: die Kürzung ist 797,81 € mal dem unentgeltlichen Teil.
  const whole = report(s)
  const t = cheapTenancy(whole)
  near((whole.expenses.items.find((i) => i.costItemId === 'd')?.gratuitousCents ?? NaN) / (1 - t.entgeltCents / t.comparisonCents), 79781, 1, 'Anteil im ganzen Jahr')
})

test('Nach Verbrauch, Zähler der Wohnung nach Personen auf die Zimmer: Ohne einen Personentag trägt kein Zimmer, sein Teil zählt nach Tagen', () => {
  // A misst 40 m³, die Wohnung mit zwei Zimmern 60 m³, Wasser 1.200 €: A 480 €, die Wohnung 720 €. Beide Zimmer sind mit 0 Personen
  // vermietet, die Abrechnung findet für die 720 € keine Basis und lässt sie beim Vermieter (außerhalb). Eine eigene Menge hat
  // dieser Teil nicht, er zählt wie der Durchschnitt der Mieter: 184/365. A 480 € × 184/365 = 241,97 € von 1.200 € × 184/365
  // = 604,93 €, Anteil A = 480,00 €.
  const flatWater = (z1: Partial<Tenancy>): TaxSource => stock(
    [tenancy('A'), tenancy('Z1', { persons: 0, ...z1 }), tenancy('Z2', { persons: 0 })], [{ ...WATER, roomSplit: 'persons' }],
    [unit('wg', { areaM2: 40 }), unit('uZ1', { areaM2: 20, parentUnitId: 'wg' }), unit('uZ2', { areaM2: 20, parentUnitId: 'wg' })],
    { meters: waterMeters(['uA', 'wg']), readings: [reading('muA', '2025-12-31', 0), reading('muA', '2026-12-31', 40), reading('mwg', '2025-12-31', 0), reading('mwg', '2026-12-31', 60)] })
  assert.equal(shareOf(report(flatWater({}), BOUGHT), 'w'), 48000)
  // Zieht der Mieter von Zimmer 1 erst am 01.10. ein, sind die 273 leeren Tage davor die einzigen Personentage der Wohnung (eine
  // Person je Leerstandstag): Die 720 € sind Leerstand, davon 92 Tage (Juli bis September) in der Besitzzeit, 720 € × 92/273
  // = 242,64 €. Anteil A = 1.200 € × 241,97 / (241,97 + 242,64) = 599,18 €.
  assert.equal(shareOf(report(flatWater({ start: '2026-10-01' }), BOUGHT), 'w'), 59918)
})

test('Nach Verbrauch mit Teilnehmerliste: Der Teil eines Zimmers außerhalb der Teilnehmer am Zähler seiner Wohnung zählt nach Tagen', () => {
  // A misst 40 m³, die Wohnung mit zwei gleich großen Zimmern 60 m³, Wasser 1.200 € nur für A und Zimmer 1: A 480 €, je Zimmer
  // 360 €, der Teil von Zimmer 2 bleibt beim Vermieter (außerhalb). Zimmer 1 ist bis Ende September leer. In der Besitzzeit:
  // A 480 € × 184/365 = 241,97 €; Mieter Zimmer 1 (92 von 92 Tagen) 90,74 €; Leerstand Zimmer 1 (92 von 273 Tagen) 90,74 €;
  // Zimmer 2 außerhalb 360 € × 184/365 = 181,48 €. Zusammen 604,93 €, Anteil A = 480,00 €.
  const s = stock(ROOM_TENANCIES, [{ ...WATER, participantUnitIds: ['uA', 'uZ1'] }], ROOMS,
    { meters: waterMeters(['uA', 'wg']), readings: [reading('muA', '2025-12-31', 0), reading('muA', '2026-12-31', 40), reading('mwg', '2025-12-31', 0), reading('mwg', '2026-12-31', 60)] })
  assert.equal(shareOf(report(s, BOUGHT), 'w'), 48000)
})

test('Vereinbarte Anteile: Teilnehmer aus einem früheren Schlüssel nehmen eine selbst genutzte Wohnung nicht aus der Rechnung (#1415)', () => {
  // A 60 €, Eigenanteil von B 30 €, B ist ab dem Kauf am 01.07. selbst genutzt. In der Besitzzeit: A 60 € × 184/365 = 30,2466 €, der Eigenanteil
  // ganz, 30 €. Anteil A = 90 € × 30,2466 / 60,2466. Zählte B nicht mit, folgte ihr Teil dem Mieter, und A bekäme 60 €.
  const partA = 6000 * 184 / 365
  const self = unit('uB', { usageChanges: [{ from: '2026-07-01', usage: 'eigen' }] })
  const got = sharesIn({ tenancies: [A], more: [self], item: { key: 'custom', customShares: { uA: 2, uB: 1 }, participantUnitIds: ['uA'] }, shares: { A: 6000 }, landlord: [{ reason: 'selfUse', cents: 3000 }], usage: byRate(() => 1) })
  nearAll(got, { A: 9000 * partA / (partA + 3000) }, 'mit gespeicherten Teilnehmern')
})

test('Vorwegabzug für Gewerbe ohne Fläche: Der Teil geht nach Einheiten, auch in der Besitzzeit (#1418)', () => {
  // 1.200 € nach Personen, 30 % vorweg für den Laden ohne eingetragene Fläche: 360 €. A allein trägt 840 €. Der Laden ist bis 30.06. vermietet, danach
  // leer. In der Besitzzeit: A 840 € × 184/365 = 423,45 €, Leerstand 360 € × 184/365 = 181,48 € (alle leeren Tage), Mieter des Ladens 0 €. Anteil A =
  // 1.200 € × 423,45 / 604,93 = 840 €. Ohne Menge für den Laden folgte sein Leerstand dem Durchschnitt der Mieter, und A bekäme mehr.
  const s = stock([A, tenancy('S', { end: '2026-06-30' })], [item('p', { key: 'persons', amountCents: 120000, commercialShare: { mode: 'percent', basisPoints: 3000 } })], [unit('uS', { areaM2: 0, kind: 'gewerbe' })])
  assert.equal(shareOf(report(s, BOUGHT), 'p'), 84000)
})

// Wasser 1.200 €, Hauptzähler und zwei Wohnungen mit Ständen zum Jahreswechsel und zum Kauf
const withRest = (main: [number, number], a: [number, number], b: [number, number], meterRest: Item['meterRest'], areaB = 50): TaxSource => stock([A, tenancy('B')], [{ ...WATER, meterRest }], [unit('uB', { areaM2: areaB })], {
  meters: [...(waterMeters(['uA', 'uB']) ?? []), { id: 'main', propertyId: H, name: 'main', unitId: null, type: 'kaltwasser' as const, unit: 'm³' }],
  readings: ([['main', main], ['muA', a], ['muB', b]] as const).flatMap(([id, [first, second]]) => [reading(id, '2025-12-31', 0), reading(id, '2026-06-30', first), reading(id, '2026-12-31', first + second)]) })

test('Verteilter Rest des Hauptzählers: Misst das Jahr keinen Rest, gibt es auch in der Besitzzeit keinen zu verteilen (#1418)', () => {
  // Hauptzähler 100 m³ (40 + 60), A und B je 50 m³ (30 + 20): Im Jahr bleibt kein Rest, die Abrechnung teilt je zur Hälfte. In der zweiten
  // Jahreshälfte mäße der Hauptzähler 20 m³ mehr; nach Fläche (50 und 150 m²) verteilt, bekäme A nur 500 €.
  const s = withRest([40, 60], [30, 20], [30, 20], { referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: [] }, 150)
  assert.equal(shareOf(report(s, BOUGHT), 'w'), 60000)
})

test('Verteilter Rest nur für eine Wohnung: Die übrigen bekommen auch in der Besitzzeit keinen Aufschlag (#1418)', () => {
  // Rest 40 m³, nur A: Hauptzähler 60 + 20, beide Wohnungen je 10 + 10. Die Abrechnung gibt A (20 + 40) / 80 von 1.200 € = 900 €. Nach dem Kauf
  // gibt es keinen Rest, A und B je 10 m³: je 600 €. Mit Aufschlag auch bei B bliebe es bei 900 €.
  const s = withRest([60, 20], [10, 10], [10, 10], { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: ['uA'], subMeters: [] })
  assert.equal(shareOf(report(s), 'w'), 90000)
  assert.equal(shareOf(report(s, BOUGHT), 'w'), 60000)
})

test('Verteilter Rest mit Teilnehmerliste: Der Zähler einer Wohnung, die nicht teilnimmt, zählt mit seinem Verbrauch in der Besitzzeit (#1412)', () => {
  // Hauptzähler 100 m³ (60 + 40), A 40 (20 + 20), B 40, alle vor dem Kauf; nur A nimmt teil. Die Abrechnung gibt A (40 + Rest 20) / 100 von 1.200 €
  // = 720 €, der Teil von B bleibt beim Vermieter (außerhalb). Nach dem Kauf: Hauptzähler 40, A 20, Rest 20, B nichts, also alles für A.
  const s = withRest([60, 40], [20, 20], [40, 0], { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] })
  const onlyA = { ...s, costItems: s.costItems.map((c) => ({ ...c, participantUnitIds: ['uA'] })) }
  assert.equal(shareOf(report(onlyA), 'w'), 72000)
  assert.equal(shareOf(report(onlyA, BOUGHT), 'w'), 120000)
})

// ---------- Verbilligte Vermietung: Tage eines Mietverhältnisses (cheapRent.ts) ----------

test('Eigennutzung an der Grenze: Ein Mietverhältnis, dessen einziger Tag im Jahr schon selbstgenutzt ist, hat keinen vermieteten Tag', () => {
  // Auszug am 01.01.2026. Zieht der Eigentümer am selben Tag ein (Januar selbstgenutzt, ab Februar wieder vermietet), ist der Tag
  // privat: 1 − 1 = 0 Tage. Zieht er am 02.01. ein, bleibt der eine Tag vermietet.
  const days = (selfFrom: string): number => {
    const flat = unit('uA', { localRents: [LOCAL_RENT], usageChanges: [{ from: selfFrom, usage: 'eigen' }, { from: '2026-02-01', usage: 'vermietet' }] })
    return cheapTenancy(report(stock([tenancy('A', { end: '2026-01-01' })], [item('g', {})], [flat]))).days
  }
  assert.equal(days('2026-01-01'), 0)
  assert.equal(days('2026-01-02'), 1)
})

test('Leerer Auszug: Die verbilligte Vermietung liest ihn als offen wie die Abrechnung, mit und ohne Kauf im Jahr', () => {
  // Im Betrieb kommt ein leerer Auszug ('') nicht bis zum Kern (readableDays.ts macht beim Lesen „läuft“ daraus); wer den Kern
  // unmittelbar mit einem solchen Schnappschuss ruft, bekommt dieselbe Zeile wie mit offenem Auszug. 200 € Kaltmiete im Monat
  // gegen 10.000 € ortsüblich: ohne Kauf 365 Tage und 2.400 € Entgelt, mit Kauf am 01.07. 184 Tage und 1.200 €.
  for (const [bought, days, entgelt] of [[undefined, 365, 240000], ['2026-07-01', 184, 120000]] as const) {
    const row = (end: string | null) => {
      const snap = snapshotFor(withOwned(stock([tenancy('A')], []), bought ? { bought } : {}), H, calendarYearPeriod(YEAR))
      return cheapTenancy(taxReport({ ...snap, tenancies: snap.tenancies.map((t) => ({ ...t, end })) }))
    }
    assert.deepEqual([row(null).days, row(null).entgeltCents], [days, entgelt], String(bought))
    assert.deepEqual(row(''), row(null), String(bought))
  }
})

// ---------- Rendite: Mietverhältnisse des Jahres (propertyReturn.ts) ----------

test('Rendite: Ein Mietverhältnis, das das Jahr nur mit einem Tag berührt, zählt mit der Miete dieses Tages', () => {
  // Einzug am 31.12.2025, 310 € Kaltmiete im Monat: für 2025 ein Tag von 31, also 10,00 €.
  const snap = snapshotFor(stock([tenancy('A', { start: '2025-12-31', baseRents: [{ from: '2025-12', monthlyCents: 31000 }] })], []), H, calendarYearPeriod(YEAR))
  const years = propertyReturnOf({ property: { id: H, name: 'Haus', purchasePriceCents: 40_000_000 }, snapshot: snap, today: '2026-12-23', ownCosts: new Map() }).years
  assert.deepEqual(years.map((y) => [y.year, y.rentCents]), [[2025, 1000], [2026, 372000]])
  // Ebenso am Rand der Besitzzeit: gekauft am 31.12.2025, der Mieter wohnt seit 2024 dort.
  const since = snapshotFor(withOwned(stock([tenancy('A', { baseRents: [{ from: '2024-01', monthlyCents: 31000 }] })], []), { bought: '2025-12-31' }), H, calendarYearPeriod(YEAR))
  const owned = propertyReturnOf({ property: { id: H, name: 'Haus', purchasePriceCents: 40_000_000 }, snapshot: since, today: '2026-12-23', ownCosts: new Map() }).years
  assert.deepEqual(owned.map((y) => [y.year, y.rentCents]), [[2025, 1000], [2026, 372000]])
})

// ---------- Eigene Heizkostenabrechnung: Mietverhältnis ganz in einer Zeit ohne Vermietung (heating.ts `usersOf`) ----------

test('Heizkosten: Ein Mietverhältnis ganz in einer Zeit ohne Vermietung ist kein Nutzer, seine Tage gehören zur Nutzung der Einheit (#1425)', () => {
  // Beispiel A der Heizung, Wohnung c: bis 30.09. vermietet (C1), ab 01.10. außerhalb der Abrechnungseinheit, ab 01.12.
  // selbstgenutzt. C2 ist erst ab dem 16.10. eingetragen und hat keine Abrechnung. Oktober und November stehen außerhalb,
  // der Dezember ist Eigenanteil, genau wie ohne C2. Vorher teilte der Anteil von C2 sich nach Tagen (46 zu 31).
  const units = [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 60, { selfPersons: 1, usageChanges: [{ from: '2025-10-01', usage: 'ausgenommen' }, { from: '2025-12-01', usage: 'eigen' }] })]
  const tenancies = [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('C1', 'c', '2020-01-01', '2025-09-30'), selfTenancy('C2', 'c', '2025-10-16', null)]
  const s = computeSettlement(selfSnapshot({ units, tenancies }))
  const users = s.heating?.[0]?.self?.units.flatMap((u) => u.users) ?? assert.fail('keine eigene Heizkostenabrechnung')
  const centsOf = (key: string): number => { const u = users.find((x) => x.key === key) ?? assert.fail(`Nutzer ${key} fehlt`); return u.heatingCents + u.waterCents }
  const part = (reason: string): number => s.landlord.rows.reduce((a, r) => a + (r.landlordParts ?? []).reduce((b, p) => b + (p.reason === reason ? p.cents : 0), 0), 0)
  assert.equal(s.statements.some((st) => st.tenancyId === 'C2'), false)
  assert.equal(users.some((x) => x.key === 'C2'), false)
  // Je Position auf ganze Cent geteilt, sechs Positionen: höchstens drei Cent Abstand.
  near(part('selfUse'), centsOf('self:c:2025-12-01'), 3, 'Eigenanteil')
  near(part('outsideUnit'), centsOf('outside:c:2025-10-01'), 3, 'außerhalb')
  const without = computeSettlement(selfSnapshot({ units, tenancies: tenancies.filter((t) => t.id !== 'C2') }))
  assert.deepEqual(s.landlord.rows.map((r) => r.landlordParts), without.landlord.rows.map((r) => r.landlordParts))
})
