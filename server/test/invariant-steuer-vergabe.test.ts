// Zufallstest zur Verteilung einer Position in der Anlage V (`distribute` in ownedWindow.ts), über alle Schlüssel, mit Kauf und Verkauf, Umbau,
// Zimmern und Wohnungen (auch nicht teilnehmenden), Eigennutzung, Zeiten außerhalb, Gradtagen, neuen Geräten, Zählern mit Lücke, einem fehlenden Miteigentumsanteil und Einheiten ohne eingetragene Fläche. Keine Wohnung steht leer. Vier Aussagen, ohne Sollwert je Fall:
// 1. Die Teile sind nie negativ und ergeben zusammen die Position. Geprüft werden die rohen Teile aus `distribute`, bevor das Blatt etwas kappt.
// 2. Ist alles unentgeltlich vermietet, was nicht selbst genutzt ist, bleibt nichts abziehbar.
// 3. Ist alles selbst genutzt, ist alles privat.
// 4. Neben einer Einheit außerhalb ist der Teil einer selbst genutzten Wohnung derselbe, wie wenn sie unentgeltlich vermietet wäre (#1529).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, keyUsageOf, settledInputOf, taxReport } from '../src/calc.ts'
import { distribute, sidesOf } from '../src/ownedWindow.ts'
import { snapshotOf, type Snapshot, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { addDays } from '../../shared/time/day.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { taxByDay } from '../testing/taxByDay.ts'
import { paysNothing } from '../testing/taxShares.ts'

const YEAR = 2025
const KEYS = ['area', 'units', 'persons', 'custom', 'devices', 'mea', 'meter', 'main', 'rest-area', 'rest-units', 'rest-persons', 'rest-meter', 'direct', 'degree-area', 'degree-direct', 'commercial-area', 'commercial-units', 'commercial-persons', 'commercial-devices'] as const
const OWNED = ['ganz', 'Kauf', 'Verkauf'] as const
const at = (k: number): string => addDays('2025-01-01', k)
const last = at(364)
type Case = { source: SnapshotSource; more: Partial<Snapshot>; window: { from: string; to: string }; kind: string; traits: string[]; label: string }

function draw(seed: number, ownOnly = false): Case {
  const rnd = makeRng(seed * 6151 + 1487)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const kind = KEYS[seed % KEYS.length] ?? 'area'
  const commercial = kind.startsWith('commercial')
  const traits = new Set<string>()
  const units: SnapshotUnit[] = []
  const tenancies: SnapshotTenancy[] = []
  const skipped: string[] = []
  // Eine Einheit mit höchstens zwei Wechseln der Nutzung; wo sie nicht selbst genutzt ist, wohnt immer jemand.
  const add = (id: string, areaM2: number, parentUnitId?: string): void => {
    const uses = (ownOnly ? ['eigen'] : ['vermietet', 'vermietet', 'eigen', 'ausgenommen']) as ('vermietet' | 'eigen' | 'ausgenommen')[]
    const pick = (): 'vermietet' | 'eigen' | 'ausgenommen' => uses[int(0, uses.length - 1)] ?? 'eigen'
    const cuts = [int(1, 170), int(171, 363)].slice(0, ownOnly ? 0 : int(0, 2))
    const phases = [pick(), ...cuts.map(pick)]
    for (const p of phases) traits.add(p)
    const rebuilt = commercial && rnd() < 0.3
    if (rebuilt) traits.add('Umbau')
    const shop = commercial && rnd() < 0.5
    units.push({ id, name: id, areaM2, participates: phases[0] === 'vermietet', selfPersons: int(1, 4), ...(phases[0] === 'eigen' ? { selfUsed: true as const } : {}), ...(parentUnitId ? { parentUnitId } : {}),
      usageChanges: [{ from: '2000-01-01', usage: phases[0] ?? 'vermietet' }, ...cuts.map((c, i) => ({ from: at(c), usage: phases[i + 1] ?? 'vermietet' }))],
      ...(shop ? { kind: 'gewerbe' as const } : {}), ...(rebuilt ? { kindChanges: [{ from: at(int(20, 340)), kind: shop ? 'wohnung' as const : 'gewerbe' as const }] } : {}) })
    const move = rnd() < 0.4 ? int(20, 340) : null
    for (const [k, [start, end]] of (move === null ? [['2010-01-01', null]] : [['2010-01-01', at(move - 1)], [at(move), null]]).entries() as Iterable<[number, [string, string | null]]>) {
      tenancies.push({ id: `${id}-${k}`, unitId: id, tenantName: `${id}-${k}`, persons: int(1, 4), personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2010-01', monthlyCents: 0 }], directCharges: paysNothing(YEAR) })
    }
  }
  // Bei jedem fünften Bestand hat eine Einheit keine eingetragene Fläche, etwa eine Garage. Ein eigener Würfel, damit die übrigen Bestände bleiben.
  const bare = makeRng(seed * 31 + 1467)() < 0.2 ? 1 : -1
  if (bare === 1) traits.add('ohne Fläche')
  for (let i = 0; i < int(2, 3); i++) { const m = int(30, 90); add(`u${i}`, i === bare ? 0 : m) }
  const flat = !commercial && kind !== 'custom' && rnd() < 0.4
  if (flat) {
    traits.add('Zimmer')
    units.push({ id: 'wg', name: 'wg', areaM2: 60, participates: true })
    add('z1', 20, 'wg')
    add('z2', 40, 'wg')
    if (!kind.startsWith('direct') && !kind.startsWith('degree') && kind !== 'main' && !kind.startsWith('rest-') && rnd() < 0.5) { skipped.push('z2'); traits.add('Zimmer nimmt nicht teil') }
  }
  // Eine ganze Wohnung nimmt nicht teil, ihr Zähler hängt aber hinter dem Hauptzähler.
  if (kind.startsWith('rest-') && rnd() < 0.3) { skipped.push('u1'); traits.add('Wohnung nimmt nicht teil') }
  const own = units.filter((u) => u.id !== 'wg')
  const [a, b] = [int(30, 170), int(190, 330)]
  const owned = OWNED[int(0, 2)] ?? 'ganz'
  traits.add(owned)
  const sold = `2025-${String(int(4, 11)).padStart(2, '0')}`
  const window = owned === 'Kauf' ? { from: at(rnd() < 0.5 ? a : b), to: last } : owned === 'Verkauf' ? { from: '2025-01-01', to: addDays(`${sold}-01`, -1) } : { from: '2025-01-01', to: last }
  const metered = kind === 'meter' || kind === 'main' || kind.startsWith('rest-')
  // Zähler je Wohnung, die Wohnung mit Zimmern hat einen für alle. Beim Hauptzähler fehlt einer Wohnung der ihre: Ihr Verbrauch ist der Rest.
  const meterUnits = metered ? units.filter((u) => !u.parentUnitId) : []
  const uses = meterUnits.map((u) => ({ u, use: int(5, 90) }))
  const read = kind === 'main' ? uses.slice(1) : uses
  const custom = own.map(() => int(1, 9))
  const sum = custom.reduce((x, y) => x + y, 0)
  // Bei jedem vierten Bestand mit Anteilen ist eine Einheit mit 0 % vereinbart, bei jedem vierten fehlt ihr Anteil (#1497).
  const special = kind === 'custom' ? Math.floor(makeRng(seed * 37 + 1497)() * 4) : 3
  if (special < 2) traits.add(special === 0 ? 'Anteil 0 %' : 'Anteil fehlt')
  const heating = kind.startsWith('degree')
  if (kind === 'mea') for (const [i, u] of own.entries()) if (i > 0) u.mea = int(50, 300)
  const key = metered ? 'meter' : kind === 'mea' ? 'external' : commercial ? kind.slice(11) : heating ? kind.slice(7) : kind
  const item: SnapshotCostItem = {
    id: 'p', period: calendarPeriod(YEAR), category: 'Gartenpflege', description: 'p', amountCents: int(50000, 400000), key: key as SnapshotCostItem['key'],
    ...(metered ? { category: 'Wasser/Abwasser', meterType: 'kaltwasser' as const, roomSplit: 'area' as const } : {}),
    ...(kind.startsWith('rest-') ? { meterRest: { referenceMeterId: null, behindMeterIds: null, key: kind.slice(5) as 'area' | 'units' | 'persons' | 'meter', unitIds: null, subMeters: [] } } : {}),
    ...(key === 'custom' ? { customShares: Object.fromEntries(own.flatMap((u, i): [string, number][] => (i === 0 && special === 1 ? [] : [[u.id, i === 0 && special === 0 ? 0 : ((custom[i] ?? 0) * 100) / (sum - (i === 0 || special > 1 ? 0 : custom[0] ?? 0))]]))) } : {}),
    ...(key === 'external' ? { externalBasis: { measure: 'mea' as const, total: 1000, totalCents: 1000000 } } : {}),
    ...(key === 'devices' ? { deviceKind: 'smokeAlarm' as const } : {}),
    ...(key === 'direct' ? { directUnitId: own[0]?.id ?? null } : {}),
    ...(heating ? { category: 'Heizung und Warmwasser', heatingTarget: 'heating' as const, heatingPlantId: 'h' } : {}),
    ...(commercial ? { commercialShare: { mode: 'percent' as const, basisPoints: int(1, 9) * 1000 } } : {}),
    ...(skipped.length > 0 ? { participantUnitIds: own.map((u) => u.id).filter((id) => !skipped.includes(id)) } : {}),
  }
  // Beim verteilten Rest nach Schlüssel fängt der Zähler einer Wohnung erst im Jahr an; was davor war, steckt im Rest.
  const late = ['rest-area', 'rest-units', 'rest-persons'].includes(kind) && rnd() < 0.3 ? at(int(5, 300)) : null
  if (late) traits.add('Zähler mit Lücke')
  const reading = (id: string, value: number): SnapshotSource['readings'] => [{ meterId: id, date: id === 'm-u0' && late ? late : '2024-12-31', value: 0 }, { meterId: id, date: last, value }]
  const all = uses.reduce((x, y) => x + y.use, 0)
  const newDevice = (): string => { traits.add('Gerät erst im Jahr'); return at(int(10, 330)) }
  const withMain = kind === 'main' || kind.startsWith('rest-')
  const equipment = own.map((u) => ({ id: `d-${u.id}`, unitId: u.id, kind: 'smokeAlarm' as const, label: 'x', quantity: int(1, 4), installedOn: key === 'devices' && rnd() < 0.4 ? newDevice() : '2015-01-01', removedOn: null, ownership: 'owned' as const, responsible: null }))
  return {
    kind, traits: [...traits], window, label: `Startwert ${seed}, ${kind}, ${own.map((u) => `${u.id} ${(u.usageChanges ?? []).map((c) => `${c.usage} ${c.from}`).join(' ')}`).join(', ')}, ${window.from} bis ${window.to}`,
    source: {
      units, tenancies, costItems: [item], payments: [], closedSettlements: [],
      meters: [...read.map(({ u }) => ({ id: `m-${u.id}`, unitId: u.id, type: 'kaltwasser' as const, name: u.id })), ...(withMain ? [{ id: 'main', unitId: null, type: 'kaltwasser' as const, name: 'main' }] : [])],
      readings: [...read.flatMap(({ u, use }) => reading(`m-${u.id}`, use)), ...(withMain ? reading('main', all + (kind === 'main' ? 0 : int(5, 80))) : [])],
    },
    more: {
      ...(owned === 'Kauf' ? { ownership: { from: window.from } } : owned === 'Verkauf' ? { ownership: { transferMonth: sold } } : {}),
      equipment,
      ...(heating ? { heatingPlants: [{ id: 'h', energy: 'gas', method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: own.map((u) => ({ unitId: u.id, heatedAreaM2: null })) }] as unknown as NonNullable<Snapshot['heatingPlants']> } : {}),
    },
  }
}
const RENT = [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }]
const taxOf = (c: Pick<Case, 'source' | 'more' | 'label'>, cheap?: ReadonlySet<string>) => {
  const units = c.source.units.map((u) => (u.id === 'wg' || cheap?.has(u.id) === false ? u : { ...u, localRents: RENT }))
  return taxReport({ ...snapshotOf({ ...c.source, units }, YEAR), ...c.more }).expenses.items.find((x) => x.costItemId === 'p') ?? assert.fail(c.label)
}

// Dieselben Bestände, dazu Mietverhältnisse und eigene Wohnungen mit 0 Personen, Einheiten ohne Fläche und Zimmer, die den Zähler ihrer Wohnung nach
// Personen teilen (#1502). Ein eigener Würfel, damit die übrigen bleiben.
function withZeros(c: Case, seed: number): Case {
  const rnd = makeRng(seed * 53 + 1502)
  const [people, areas, split] = [rnd() < 0.7 ? 0.6 : 0, rnd() < 0.5 ? 0.6 : 0, rnd() < 0.5]
  const traits = [...c.traits, ...(people > 0 ? ['0 Personen'] : []), ...(areas > 0 ? ['0 m²'] : []), ...(split && c.traits.includes('Zimmer') ? ['Zimmer nach Personen'] : [])]
  return { ...c, traits, label: `${c.label}, mit Nullen`, source: { ...c.source,
    units: c.source.units.map((u) => ({ ...u, ...(rnd() < people / 2 ? { selfPersons: 0 } : {}), ...(u.id !== 'wg' && rnd() < areas ? { areaM2: 0 } : {}) })),
    tenancies: c.source.tenancies.map((t) => ({ ...t, ...(rnd() < people ? { persons: 0 } : {}) })),
    costItems: c.source.costItems.map((x) => (split && x.key === 'meter' ? { ...x, roomSplit: 'persons' as const } : x)) } }
}

// Dieselben Bestände, dazu was die Abrechnung niemandem zuordnet (#1509): Anteile unter 100 %, ein Rest des Hauptzählers, der beim Vermieter bleibt. Der Kauf
// liegt an einem beliebigen Tag, und manchmal zieht der nächste Mieter ein, bevor der vorige auszieht (#1514).
function withRests(c: Case, seed: number): Case {
  const rnd = makeRng(seed * 71 + 1509)
  const traits = [...c.traits]
  const [part, landlord, day, twice] = [0.3 + rnd() * 0.65, rnd() < 0.6, 1 + Math.floor(rnd() * 364), rnd() < 0.3 ? 1 + Math.floor(rnd() * 40) : 0]
  const costItems = c.source.costItems.map((x): SnapshotCostItem => {
    if (x.key === 'custom') { traits.push('Anteile unter 100 %'); return { ...x, customShares: Object.fromEntries(Object.entries(x.customShares ?? {}).map(([id, v]) => [id, v * part])) } }
    if (x.key === 'meter' && landlord && c.source.meters.some((m) => m.unitId === null)) { traits.push('Rest beim Vermieter'); return { ...x, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [] } } }
    return x
  })
  const tenancies = c.source.tenancies.map((t) => (twice > 0 && t.end !== null ? { ...t, end: addDays(t.end, twice) } : t))
  if (twice > 0 && c.source.tenancies.some((t) => t.end !== null)) traits.push('Überschneidung')
  const buys = c.more.ownership?.from !== undefined
  return { ...c, traits, label: `${c.label}, mit Rest${buys ? `, Kauf ${at(day)}` : ''}${twice > 0 ? `, ${twice} Tage doppelt` : ''}`, source: { ...c.source, costItems, tenancies },
    ...(buys ? { window: { from: at(day), to: last }, more: { ...c.more, ownership: { from: at(day) } } } : {}) }
}

test('Verteilung in der Anlage V: Kein Teil ist negativ, und alle ergeben zusammen genau die Position', () => {
  const [failures, seen]: [string[], Map<string, number>] = [[], new Map()]
  for (let i = 3; i < 9000; i++) {
    const seed = Math.floor(i / 3)
    const c = i % 3 === 0 ? draw(seed) : i % 3 === 1 ? withZeros(draw(seed), seed) : withRests(draw(seed), seed)
    const snapshot = { ...snapshotOf(c.source, YEAR), ...c.more }
    const item = snapshot.costItems[0] ?? assert.fail('keine Position')
    const period = { from: '2025-01-01', to: last }
    const settlement = computeSettlement(snapshot)
    const undistributed = settlement.landlord.rows.some((r) => (r.landlordParts ?? []).some((x) => x.reason === 'noBasis' && x.cents !== 0))
    const input = settledInputOf(snapshot, item, settlement, period, c.window, keyUsageOf(snapshot, item, period))
    const sides = undistributed ? sidesOf(input) : null
    if (sides !== null) c.traits.push('Seite ohne Menge')
    const got = distribute(sides ?? input, undistributed && sides === null)
    const parts = [got.self.settled, got.self.area, got.self.rest, ...[...got.held.values()].flatMap((x) => [x.settled, x.aside, x.area, x.rest])]
    const sum = parts.reduce((a, x) => a + x, 0)
    if (Math.abs(sum - 1) > 1e-9 || parts.some((x) => x < -1e-9)) failures.push(`${c.label}: Summe ${sum}, kleinster Teil ${Math.min(...parts)}`)
    for (const t of [c.kind, ...c.traits]) seen.set(t, (seen.get(t) ?? 0) + 1)
  }
  assert.deepEqual(failures.slice(0, 6), [], `${failures.length} Abweichungen`)
  for (const t of [...KEYS, ...OWNED, 'eigen', 'ausgenommen', 'Umbau', 'Zimmer', 'Zimmer nimmt nicht teil', 'Wohnung nimmt nicht teil', 'Gerät erst im Jahr', 'Zähler mit Lücke', 'ohne Fläche', '0 Personen', '0 m²', 'Zimmer nach Personen']) assert.ok((seen.get(t) ?? 0) >= 100, `${t} kommt zu selten vor: ${seen.get(t)}`)
  for (const t of ['Anteil 0 %', 'Anteil fehlt', 'Seite ohne Menge']) assert.ok((seen.get(t) ?? 0) >= 15, `${t} kommt zu selten vor: ${seen.get(t)}`)
})

test('Alles unentgeltlich vermietet und kein Leerstand: Nichts ist abziehbar', () => {
  const [failures, seen]: [string[], Map<string, number>] = [[], new Map()]
  let unsplit = 0
  for (let i = 3; i < 7500; i++) {
    const seed = Math.floor(i / 3)
    const c = i % 3 === 0 ? draw(seed) : i % 3 === 1 ? withZeros(draw(seed), seed) : withRests(draw(seed), seed)
    const item = taxOf(c)
    for (const t of c.traits) seen.set(t, (seen.get(t) ?? 0) + 1)
    // Je Mietverhältnis auf Cent gerundet, über einen Teil des Jahres wiegt der Rundungscent der Abrechnung mehr.
    const days = (Date.parse(c.window.to) - Date.parse(c.window.from)) / 864e5 + 1
    // Geht es nach Fläche und fehlt eine, teilt Mietfuchs nicht auf und sagt es; dann bleibt alles abziehbar, bis sie eingetragen ist.
    if (item.allocation === 'unsplittable') { assert.ok(c.traits.includes('ohne Fläche') || c.traits.includes('0 m²'), c.label); unsplit++; continue }
    if (item.deductibleCents < 0 || item.deductibleCents > 2 + c.source.tenancies.length * (1 + 365 / days)) failures.push(`${c.label}: privat ${item.privateCents}, unentgeltlich ${item.gratuitousCents}, abziehbar ${item.deductibleCents} von ${item.amountCents}`)
  }
  assert.deepEqual(failures.slice(0, 6), [], `${failures.length} Abweichungen`)
  assert.ok(unsplit < 700, `${unsplit} nicht aufteilbar`)
  for (const t of ['Anteile unter 100 %', 'Rest beim Vermieter', 'Überschneidung', '0 Personen', 'Umbau', 'Kauf', 'Verkauf']) assert.ok((seen.get(t) ?? 0) >= 60, `${t} kommt zu selten vor: ${seen.get(t)}`)
})

// Eine Wohnung ist das ganze Jahr entweder selbst genutzt oder unentgeltlich vermietet, mit denselben Personen: Nicht abziehbar ist beide Male dasselbe.
test('Selbst genutzt oder unentgeltlich vermietet: Für die Steuer zählt derselbe Teil, auch neben einer Einheit außerhalb', () => {
  const [failures, seen]: [string[], Map<string, number>] = [[], new Map()]
  for (let i = 2; i < 6000; i++) {
    const seed = Math.floor(i / 2)
    const c = i % 2 === 0 ? draw(seed) : withRests(draw(seed), seed)
    const units = c.source.units.filter((u) => u.id !== 'wg')
    const x = units[seed % units.length] ?? assert.fail(c.label)
    // Ohne Fläche lässt sich keine Quote bilden, dann ist nichts unentgeltlich.
    if (!(x.areaM2 > 0)) continue
    // Fehlt einer Wohnung der Miteigentumsanteil, nimmt sie ihren Teil ohne Einheit außerhalb nur den Mietern: Der Eigenanteil steht dann laut Abrechnung fest.
    if (c.kind === 'mea') for (const u of units) u.mea ??= 100
    const as = (own: boolean) => {
      const { usageChanges: _changes, selfUsed: _self, ...rest } = x
      const held: SnapshotTenancy = { ...(c.source.tenancies.find((t) => t.unitId === x.id) ?? assert.fail(c.label)), id: 'x', persons: x.selfPersons ?? 1, start: '2010-01-01', end: null }
      const item = taxOf({ ...c, source: { ...c.source, units: c.source.units.map((u) => (u.id !== x.id ? u : { ...rest, participates: !own, ...(own ? { selfUsed: true } : {}) })),
        tenancies: [...c.source.tenancies.filter((t) => t.unitId !== x.id), ...(own ? [] : [held])] } }, new Set([x.id]))
      return { item, cents: item.privateCents + (item.gratuitousCents ?? 0) }
    }
    const [own, free] = [as(true), as(false)]
    const beside = units.some((u) => u.id !== x.id && (u.usageChanges ?? []).some((k) => k.usage === 'ausgenommen'))
    // Nach Personen ohne Einheit außerhalb und ohne Kauf steht der Eigenanteil laut Abrechnung fest, auch wenn sie bei anderen Leerstand mit einer Person zählt.
    if (c.kind === 'persons' && !beside && c.traits.includes('ganz')) continue
    if (own.item.allocation === 'unsplittable' || free.item.allocation === 'unsplittable') continue
    for (const t of [...(beside ? [`${c.kind} neben außerhalb`] : []), ...c.traits]) seen.set(t, (seen.get(t) ?? 0) + 1)
    const days = (Date.parse(c.window.to) - Date.parse(c.window.from)) / 864e5 + 1
    if (Math.abs(own.cents - free.cents) > 2 + c.source.tenancies.length * (1 + 365 / days)) failures.push(`${c.label}: ${x.id} selbst genutzt ${own.cents}, unentgeltlich ${free.cents} von ${own.item.amountCents}`)
  }
  assert.deepEqual(failures.slice(0, 6), [], `${failures.length} Abweichungen`)
  for (const k of KEYS) assert.ok((seen.get(`${k} neben außerhalb`) ?? 0) >= 40, `${k} neben einer Einheit außerhalb kommt zu selten vor: ${seen.get(`${k} neben außerhalb`)}`)
})

test('Vorwegabzug: Der Teil der Gewerbeseite hängt nicht davon ab, wer auf der Wohnseite wohnt (#1519)', () => {
  const failures: string[] = []
  for (let seed = 1; seed <= 600; seed++) {
    const rnd = makeRng(seed * 89 + 1519)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const [amountCents, basisPoints] = [int(50000, 400000), int(1, 9) * 1000]
    const key = (['area', 'units', 'persons', 'devices'] as const)[seed % 4] ?? 'area'
    const flats = Array.from({ length: int(1, 3) }, (_, i) => ({ id: `w${i}`, area: int(30, 90), change: rnd() < 0.7 ? int(5, 360) : null, move: rnd() < 0.7 ? int(5, 360) : null, late: rnd() < 0.5 ? int(5, 360) : null,
      uses: [(['vermietet', 'eigen', 'ausgenommen'] as const)[int(0, 2)] ?? 'eigen', (['vermietet', 'eigen', 'ausgenommen'] as const)[int(0, 2)] ?? 'eigen'] as const, persons: [int(1, 5), int(1, 5), int(1, 5)] as const }))
    const base = { personHistory: [], prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2010-01', monthlyCents: 0 }], directCharges: paysNothing(YEAR) }
    const device = (unitId: string, installedOn: string) => ({ id: `d-${unitId}`, unitId, kind: 'smokeAlarm' as const, label: 'x', quantity: 1, installedOn, removedOn: null, ownership: 'owned' as const, responsible: null })
    const ownership = [{}, { from: at(int(1, 363)) }, { transferMonth: `2025-${String(int(2, 12)).padStart(2, '0')}` }][int(0, 2)] ?? {}
    const item = taxOf({ label: `Startwert ${seed}`, more: { ownership, equipment: [device('shop', '2015-01-01'), ...flats.map((u) => device(u.id, u.late === null ? '2015-01-01' : at(u.late)))] }, source: {
      units: [{ id: 'shop', name: 'shop', areaM2: 40, participates: true, kind: 'gewerbe' as const }, ...flats.map((u) => ({ id: u.id, name: u.id, areaM2: u.area, selfPersons: u.persons[2], participates: u.uses[0] === 'vermietet', ...(u.uses[0] === 'eigen' ? { selfUsed: true as const } : {}),
        usageChanges: [{ from: '2000-01-01', usage: u.uses[0] }, ...(u.change === null ? [] : [{ from: at(u.change), usage: u.uses[1] }])] }))],
      tenancies: [{ ...base, id: 'shop', unitId: 'shop', tenantName: 'shop', persons: 2, start: '2010-01-01', end: null }, ...flats.flatMap((u) => [{ ...base, id: `${u.id}-0`, unitId: u.id, tenantName: u.id, persons: u.persons[0], start: '2010-01-01', end: u.move === null ? null : at(u.move - 1) },
        ...(u.move === null ? [] : [{ ...base, id: `${u.id}-1`, unitId: u.id, tenantName: u.id, persons: u.persons[1], start: at(u.move), end: null }])])],
      costItems: [{ id: 'p', period: calendarPeriod(YEAR), category: 'Gartenpflege', description: 'p', amountCents, key, commercialShare: { mode: 'percent', basisPoints }, ...(key === 'devices' ? { deviceKind: 'smokeAlarm' as const } : {}) }],
      payments: [], closedSettlements: [], meters: [], readings: [],
    } }, new Set(['shop']))
    const want = (amountCents * basisPoints) / 10000
    if (Math.abs((item.gratuitousCents ?? 0) - want) > 8 + 365 / 30) failures.push(`Startwert ${seed}, ${key}, ${JSON.stringify(ownership)}: Laden ${item.gratuitousCents} statt ${want} von ${amountCents}; ${JSON.stringify(flats)}`)
  }
  assert.deepEqual(failures.slice(0, 4), [], `${failures.length} Abweichungen`)
})

test('Überschneidung in einer Wohnung ändert den Teil der anderen Wohnungen nicht, außer nach Personen (#1514)', () => {
  const failures: string[] = []
  let checked = 0
  for (let seed = 1; seed <= 3000; seed++) {
    const c = draw(seed)
    if (c.kind.includes('persons') || !c.source.tenancies.some((t) => t.unitId === 'u0' && t.end !== null)) continue
    checked++
    const days = 1 + (seed % 60)
    const twice = { ...c, source: { ...c.source, tenancies: c.source.tenancies.map((t) => (t.unitId === 'u0' && t.end !== null ? { ...t, end: addDays(t.end, days) } : t)) } }
    const others = new Set(c.source.units.map((u) => u.id).filter((id) => id !== 'u0'))
    const [a, b] = [taxOf(c, others), taxOf(twice, others)]
    const length = (Date.parse(c.window.to) - Date.parse(c.window.from)) / 864e5 + 1
    if ([[a.privateCents, b.privateCents], [a.gratuitousCents ?? 0, b.gratuitousCents ?? 0]].some(([x = 0, y = 0]) => Math.abs(x - y) > 3 + (c.source.tenancies.length * 365) / length)) failures.push(`${c.label}, ${days} Tage doppelt: ${b.privateCents}/${b.gratuitousCents} statt ${a.privateCents}/${a.gratuitousCents} von ${a.amountCents}`)
  }
  assert.deepEqual(failures.slice(0, 6), [], `${failures.length} von ${checked} Abweichungen`)
  assert.ok(checked > 500, `geprüft ${checked}`)
})

test('Alles selbst genutzt: Die Position ist ganz privat', () => {
  const failures: string[] = []
  for (let seed = 1; seed <= 1000; seed++) {
    const c = draw(seed, true)
    const item = taxOf(c)
    if (item.allocation === 'unsplittable' && c.traits.includes('ohne Fläche')) continue
    if (Math.abs(item.privateCents - item.amountCents) > 1) failures.push(`${c.label}: privat ${item.privateCents} von ${item.amountCents}`)
  }
  assert.deepEqual(failures.slice(0, 6), [], `${failures.length} Abweichungen`)
})

// ---------- Einzelbeträge (#1451, #1493) ----------
// Mieterwechsel, Leerstand, eigene Wohnungen und Zeiten außerhalb; ein Teil der Mietverhältnisse und eigenen Wohnungen hat einen Betrag. Den
// Sollwert zählt taxByDay.ts Tag für Tag: Was die Beträge offen lassen, geht nach Fläche an jeden Tag jeder Wohnung ohne Betrag, eigene Tage
// sind privat, bewohnte unentgeltlich, leere abziehbar.
type Day = 'vermietet' | 'eigen' | 'ausgenommen'
type AmountsCase = Pick<Case, 'source' | 'more' | 'traits' | 'label'>
function drawAmounts(seed: number, ownOnly = false): AmountsCase {
  const rnd = makeRng(seed * 7919 + 1493)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const traits = new Set<string>()
  const flats = Array.from({ length: int(2, 4) }, (_, i) => {
    const uses: Day[] = ownOnly ? ['eigen'] : ['vermietet', 'vermietet', 'eigen', 'ausgenommen']
    const pick = (): Day => uses[int(0, uses.length - 1)] ?? 'eigen'
    const changeAt = !ownOnly && rnd() < 0.4 ? int(20, 340) : null
    const [first, second] = [pick(), pick()]
    const usageOn = (d: number): Day => (changeAt !== null && d >= changeAt ? second : first)
    // Höchstens zwei Mietverhältnisse, dazwischen und danach kann die Wohnung leer stehen.
    const [end, start] = [int(60, 200), int(201, 330)]
    const spans: [number, number][] = ownOnly ? [] : ([[[-5000, 9999]], [[-5000, end - 1], [end, 9999]], [[-5000, end], [start, 9999]], [[-5000, end]], []] as [number, number][][])[int(0, 4)] ?? []
    return { id: `u${i}`, area: int(30, 90), usageOn, first, second, changeAt, self: rnd() < 0.3 ? int(1000, 20000) : null,
      held: spans.map(([a, b], k) => ({ id: `u${i}-${k}`, a, b, amount: rnd() < 0.6 ? int(1000, 40000) : null })) }
  })
  const buy = rnd() < 0.4 && !ownOnly ? int(30, 330) : 0
  traits.add(buy > 0 ? 'Kauf' : 'ganz')
  const year = Array.from({ length: 365 }, (_, d) => d)
  const paid = new Set(flats.flatMap((u) => u.held.filter((t) => t.amount !== null && year.some((d) => d >= t.a && d <= t.b && u.usageOn(d) === 'vermietet')).map((t) => t.id)))
  // Nie mehr als die Rechnung, sonst verteilt die Abrechnung nichts.
  const entered = flats.reduce((a, u) => a + (u.self ?? 0) + u.held.reduce((b, t) => b + (t.amount ?? 0), 0), 0)
  const amountCents = entered + (rnd() < 0.2 ? 0 : int(20000, 200000)) || 50000
  let open = false
  for (const u of flats) for (const d of year.filter((x) => x >= buy)) {
    const t = u.held.find((x) => d >= x.a && d <= x.b)
    const [use, own] = [u.usageOn(d), u.self !== null]
    const trait = use === 'eigen' ? (own ? 'eigene Wohnung mit Betrag' : 'eigene Wohnung ohne Betrag') : t === undefined ? 'leer' : paid.has(t.id) ? 'Mieter mit Betrag' : use === 'ausgenommen' ? 'außerhalb ohne Betrag' : 'Mieter ohne Betrag'
    traits.add(trait)
    open ||= !trait.endsWith('mit Betrag')
  }
  if (!open) traits.add('alle mit Betrag')
  if (flats.some((u) => u.held.length === 2)) traits.add('Mieterwechsel')
  return {
    traits: [...traits], label: `Startwert ${seed}, Kauf ${buy > 0 ? at(buy) : 'nein'}`,
    more: buy > 0 ? { ownership: { from: at(buy) } } : {},
    source: {
      units: flats.map((u) => ({ id: u.id, name: u.id, areaM2: u.area, participates: u.first === 'vermietet', selfPersons: 1, ...(u.first === 'eigen' ? { selfUsed: true as const } : {}),
        usageChanges: [{ from: '2000-01-01', usage: u.first }, ...(u.changeAt === null ? [] : [{ from: at(u.changeAt), usage: u.second }])] })),
      tenancies: flats.flatMap((u) => u.held.map((t) => ({ id: t.id, unitId: u.id, tenantName: t.id, persons: 1, personHistory: [], start: t.a < 0 ? '2010-01-01' : at(t.a), end: t.b > 400 ? null : at(t.b), prepayments: [], prepaymentOverrides: {},
        baseRents: [{ from: '2010-01', monthlyCents: 0 }], directCharges: paysNothing(YEAR) }))),
      costItems: [{ id: 'p', period: calendarPeriod(YEAR), category: 'Müllbeseitigung', description: 'p', amountCents, key: 'amounts',
        tenancyAmounts: Object.fromEntries(flats.flatMap((u) => u.held.flatMap((t): [string, number][] => (t.amount === null ? [] : [[t.id, t.amount]])))),
        selfAmounts: Object.fromEntries(flats.flatMap((u): [string, number][] => { return u.self === null ? [] : [[u.id, u.self]] })) }],
      payments: [], closedSettlements: [], meters: [], readings: [],
    },
  }
}

test('Einzelbeträge, alles unentgeltlich vermietet: Abziehbar bleibt nur, was auf leere Zeiten fällt', () => {
  const [failures, seen]: [string[], Map<string, number>] = [[], new Map()]
  for (let seed = 1; seed <= 3000; seed++) {
    const c = drawAmounts(seed)
    const [item, snapshot] = [taxOf(c), { ...snapshotOf(c.source, YEAR), ...c.more }]
    const want = taxByDay(snapshot, snapshot.costItems[0] ?? assert.fail(c.label), new Set(c.source.tenancies.map((t) => t.id)), { from: c.more.ownership?.from ?? at(0), to: last }) ?? assert.fail(c.label)
    const [own, held] = [want.privateShare * item.amountCents, [...want.shares.values()].reduce((a, x) => a + x, 0) * item.amountCents]
    const limit = 2 + c.source.tenancies.length
    if (Math.abs(item.privateCents - own) > limit || Math.abs((item.gratuitousCents ?? 0) - held) > limit) failures.push(`${c.label}: privat ${item.privateCents} statt ${Math.round(own)}, unentgeltlich ${item.gratuitousCents} statt ${Math.round(held)} von ${item.amountCents}`)
    // Ohne Leerstand bleibt nichts abziehbar, auch wenn alle einen Betrag haben und etwas übrig ist (#1509).
    if (!c.traits.includes('leer') && item.deductibleCents > limit) failures.push(`${c.label}: abziehbar ${item.deductibleCents}`)
    for (const t of c.traits) seen.set(t, (seen.get(t) ?? 0) + 1)
  }
  assert.deepEqual(failures.slice(0, 6), [], `${failures.length} Abweichungen`)
  for (const t of ['Kauf', 'ganz', 'Mieterwechsel', 'leer', 'eigene Wohnung ohne Betrag', 'eigene Wohnung mit Betrag', 'Mieter ohne Betrag', 'außerhalb ohne Betrag', 'alle mit Betrag']) assert.ok((seen.get(t) ?? 0) >= 20, `${t} kommt zu selten vor: ${seen.get(t)}`)
})

test('Einzelbeträge, alles selbst genutzt und kein Betrag eingetragen: Die Position ist ganz privat', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const c = drawAmounts(seed, true)
    const source = { ...c.source, costItems: c.source.costItems.map((x) => ({ ...x, selfAmounts: {} })) }
    const item = taxOf({ ...c, source })
    assert.equal(item.privateCents, item.amountCents, c.label)
  }
})

// **Ohne Vergleichsrechnung:** Der Tagesrechner oben folgt denselben Regeln wie die App und übersähe eine falsche. Diese Aussagen brauchen keine:
// Ist alles unentgeltlich oder privat, bleibt nichts abziehbar, auch mit Mieterwechsel. Wohnt jeder das ganze Jahr dort, ändert ein anderer Tag des
// Kaufs oder Verkaufs höchstens rund einen Tag und 1 Cent mehr Betrag höchstens rund 1 Cent, auch wenn Wohnungen zeitweise außerhalb sind.
test('Einzelbeträge, ohne Vergleichsrechnung: Nichts bleibt abziehbar, und kein Betrag springt mit dem Kauftag oder einem Cent (#1501, #1507)', () => {
  const [failures, seen]: [string[], Map<string, number>] = [[], new Map()]
  for (let seed = 1; seed <= 800; seed++) {
    const rnd = makeRng(seed * 4099 + 1507)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    const flats = Array.from({ length: int(2, 4) }, (_, i) => {
      const own = i > 0 && rnd() < 0.35
      const [change, back] = [!own && rnd() < 0.6 ? int(20, 340) : null, rnd() < 0.4]
      return { id: `u${i}`, own, change, back, area: int(30, 90), amount: rnd() < 0.8 ? int(1, 60000) : null, moved: !own && rnd() < 0.3 ? int(60, 300) : null, later: rnd() < 0.7 ? int(1, 60000) : null }
    })
    const cheap = new Set(flats.filter(() => rnd() < 0.5).map((u) => u.id))
    const [buys, day] = [rnd() < 0.5, int(40, 320)]
    const month = int(3, 11)
    const extra = rnd() < 0.4 ? 0 : int(1, 80000)
    const run = (moves: boolean, all: boolean, step: 'tag' | 'cent' | null = null): readonly number[] => {
      const held = flats.flatMap((u) => u.own ? [] : moves && u.moved !== null
        ? [{ id: `${u.id}-0`, unitId: u.id, start: '2010-01-01', end: at(u.moved - 1), amount: u.amount }, { id: `${u.id}-1`, unitId: u.id, start: at(u.moved), end: null, amount: u.later }]
        : [{ id: `${u.id}-0`, unitId: u.id, start: '2010-01-01', end: null, amount: u.amount }])
      const selfs = flats.flatMap((u): [string, number][] => (u.own && u.amount !== null ? [[u.id, u.amount]] : []))
      const given = held.flatMap((t): [string, number][] => (t.amount === null ? [] : [[t.id, t.amount]]))
      const first = given[0] ?? selfs[0]
      const cent = step === 'cent' && first !== undefined ? 1 : 0
      if (first !== undefined) first[1] += cent
      // Etwas bleibt übrig, ob jemand ohne Betrag wohnt oder alle einen haben (#1509).
      const amountCents = [...given, ...selfs].reduce((a, [, x]) => a + x, 0) + 100 + extra
      const shift = step === 'tag' ? 1 : 0
      const ownership = buys ? { from: at(day + shift) } : { transferMonth: `${YEAR}-${String(month).padStart(2, '0')}` }
      const item = taxOf({ label: `Startwert ${seed}`, more: { ownership }, source: {
        units: flats.map((u) => { const [a, b] = u.back ? ['ausgenommen', 'vermietet'] as const : ['vermietet', 'ausgenommen'] as const
          return { id: u.id, name: u.id, areaM2: u.area, selfPersons: 1, participates: !u.own && !(u.change !== null && u.back), ...(u.own ? { selfUsed: true as const } : {}), ...(u.change === null ? {} : { usageChanges: [{ from: '2000-01-01', usage: a }, { from: at(u.change), usage: b }] }) } }),
        tenancies: held.map(({ amount: _, ...t }) => ({ ...t, tenantName: t.id, persons: 1, personHistory: [], prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2010-01', monthlyCents: 0 }], directCharges: paysNothing(YEAR) })),
        costItems: [{ id: 'p', period: calendarPeriod(YEAR), category: 'Müllbeseitigung', description: 'p', amountCents, key: 'amounts', tenancyAmounts: Object.fromEntries(given), selfAmounts: Object.fromEntries(selfs) }],
        payments: [], closedSettlements: [], meters: [], readings: [],
      } }, all ? undefined : cheap)
      return [item.privateCents, item.gratuitousCents ?? 0, item.deductibleCents, amountCents]
    }
    const label = `Startwert ${seed}, ${buys ? `Kauf ${at(day)}` : `Verkauf vor ${month}`}`
    for (const moves of [false, true]) { const got = run(moves, true); if (Math.abs(got[2] ?? 0) > 6) failures.push(`${label}${moves ? ', Mieterwechsel' : ''}: abziehbar ${got[2]} von ${got[3]}`) }
    const plain = run(false, false)
    for (const [step, limit] of [['cent', 6], ['tag', 6 + (2 * (plain[3] ?? 0)) / (365 - day)]] as const) {
      if (step === 'tag' && !buys) continue
      const got = run(false, false, step)
      if ([0, 1, 2].some((k) => Math.abs((got[k] ?? 0) - (plain[k] ?? 0)) > limit)) failures.push(`${label}, ein ${step} mehr: ${got} statt ${plain}`)
    }
    for (const [trait, on] of Object.entries({ Kauf: buys, Verkauf: !buys, außerhalb: flats.some((u) => u.change !== null), Eigenbetrag: flats.some((u) => u.own && u.amount !== null), Wechsel: flats.some((u) => u.moved !== null) })) if (on) seen.set(trait, (seen.get(trait) ?? 0) + 1)
  }
  assert.deepEqual(failures.slice(0, 6), [], `${failures.length} Abweichungen`)
  for (const t of ['Kauf', 'Verkauf', 'außerhalb', 'Eigenbetrag', 'Wechsel']) assert.ok((seen.get(t) ?? 0) >= 100, `${t} kommt zu selten vor: ${seen.get(t)}`)
})
