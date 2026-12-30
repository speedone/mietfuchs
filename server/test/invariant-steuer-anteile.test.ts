// Zufallstest zur Kürzung bei verbilligter Vermietung: Die Anteile je Wohnung kommen aus **einer** Verteilung (ownedWindow.ts), gleich, wo
// die Abrechnung ihre Kosten führt (beim Mieter, außerhalb, Leerstand, Pauschale, nicht vereinbart, selbst erledigt).
//
// Jede Wohnung ist das ganze Jahr bewohnt. Die ortsübliche Miete ist so hoch, dass die Quote praktisch 0 ist: Die Kürzung einer Wohnung ist
// dann ihr ganzer Anteil an der Position. Gelesen werden die Anteile im Rechenweg, vor der Begrenzung auf den abziehbaren Betrag; die Summe
// muss von selbst aufgehen: Kosten = privater Teil + Anteile aller Wohnungen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, keyUsageOf, settledInputOf } from '../src/calc.ts'
import { distribute } from '../src/ownedWindow.ts'
import { snapshotOf, type Snapshot, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { addDays } from '../../shared/time/day.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { paysNothing, taxSharesOf, type Shares } from '../testing/taxShares.ts'

const MODELS = ['Abrechnung', 'Pauschale', 'Inklusivmiete', 'nicht vereinbart', 'zum Teil selbst erledigt', 'ganz selbst erledigt'] as const
const AWAY = ['nie', 'Anfang', 'Mitte', 'Ende', 'ein Tag'] as const
const KEYS = ['area', 'units', 'persons', 'custom', 'devices', 'meter', 'rest-area', 'rest-meter', 'rest-persons', 'amounts', 'commercial'] as const
const OWNED = ['ganz', 'Kauf', 'Verkauf'] as const
type Case = { source: SnapshotSource; equipment: NonNullable<Snapshot['equipment']>; ownership?: Snapshot['ownership']; kind: (typeof KEYS)[number]; models: string[]; away: string[]; owned: string; length: number; amount: number }
const YEAR = 2025
const DAYS = 365
const at = (k: number): string => addDays('2025-01-01', k)

function draw(seed: number): Case {
  const rnd = makeRng(seed * 7919 + 1467)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const some = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T
  const kind = KEYS[seed % KEYS.length] ?? 'area'
  const n = int(2, 4)
  const amount = int(50000, 400000)
  const month = int(3, 10)
  const drawn = some(OWNED)
  const start = `${YEAR}-${String(month).padStart(2, '0')}-01`
  const units: SnapshotUnit[] = []
  const tenancies: SnapshotTenancy[] = []
  const notAgreed: string[] = []
  const [models, away]: [string[], string[]] = [[], []]
  for (let i = 0; i < n; i++) {
    const id = `u${i}`
    // Eine Wohnung ab und zu die eigene; ihre Zeit zählt als privater Teil.
    // (nicht bei vereinbarten Anteilen: Ihr privater Teil folgt an Tagen mit einer Einheit außerhalb der Fläche, die Anteile bleiben)
    const self = i === n - 1 && n > 2 && rnd() < 0.35 && kind !== 'custom'
    const place = self ? 'nie' : some(AWAY)
    const a = int(10, 170)
    const b = a + int(1, 170)
    const changes = place === 'nie' ? [] : place === 'Anfang' ? [{ from: '2020-01-01', usage: 'ausgenommen' as const }, { from: at(a), usage: 'vermietet' as const }]
      : place === 'Ende' ? [{ from: at(b), usage: 'ausgenommen' as const }]
      : [{ from: at(a), usage: 'ausgenommen' as const }, { from: at(place === 'ein Tag' ? a + 1 : b), usage: 'vermietet' as const }]
    units.push({ id, name: id, areaM2: int(30, 90), participates: !self, ...(self ? { selfUsed: true as const, selfPersons: int(1, 3) } : {}), usageChanges: changes, ...(kind === 'commercial' && i === 0 ? { kind: 'gewerbe' as const } : {}) })
    away.push(place)
    if (self) continue
    const model = kind === 'amounts' || (kind === 'commercial' && i === 0) ? 'Abrechnung' : some(MODELS)
    models.push(model)
    const cut = int(2, 11)
    tenancies.push({
      id: `t${i}`, unitId: id, tenantName: `t${i}`, // Nach einer Zeit außerhalb zählt die Abrechnung den Mieter beim Rest nach Personen als eine Person (ownedWindow.ts, `asHeld`).
      persons: kind === 'rest-persons' ? 1 : int(1, 4), personHistory: [], start: '2010-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2010-01', monthlyCents: 0 }],
      directCharges: paysNothing(YEAR),
      ...(model === 'Pauschale' ? { costModel: 'flatRate' as const } : model === 'Inklusivmiete' ? { costModel: 'inclusive' as const } : {}),
      ...(model === 'zum Teil selbst erledigt' ? { caretakerTasks: [{ task: 'Gartenpflege', from: `${YEAR}-${String(cut).padStart(2, '0')}` }] } : model === 'ganz selbst erledigt' ? { caretakerTasks: [{ task: 'Gartenpflege', from: '2010-01' }] } : {}),
    })
    if (model === 'nicht vereinbart') notAgreed.push(`t${i}`)
  }
  // Einzelbeträge nennen ihren Empfänger selbst: Endet eine Zeit vor dem Kauf oder gibt es einen Eigenbetrag, sagt der Betrag nichts über
  // die Besitzzeit. Im Kaufjahr deshalb nur ohne beides.
  const owned = kind === 'amounts' && (away.some((x) => x !== 'nie') || units.some((u) => u.selfUsed)) ? 'ganz' : drawn
  const meter = kind === 'meter' || kind.startsWith('rest-')
  const own = units.map(() => int(5, 90))
  // Die vereinbarten Anteile ergeben 100 %, die Einzelbeträge die Rechnung: Sonst bliebe ein Teil bei niemandem.
  const shares = units.map(() => int(1, 9))
  const [shareSum, last] = [shares.reduce((x, y) => x + y, 0), units.length - 1]
  const part = (i: number, whole: number): number => (i === last ? whole - units.slice(0, last).reduce((x, _, k) => x + Math.round((whole * (shares[k] ?? 0)) / shareSum), 0) : Math.round((whole * (shares[i] ?? 0)) / shareSum))
  const item: SnapshotCostItem = {
    id: 'p', period: calendarPeriod(YEAR), category: 'Gartenpflege', description: 'p', amountCents: amount, ...(meter || kind === 'amounts' ? {} : { doneByCaretaker: true as const }), notAgreedTenancyIds: notAgreed,
    key: meter ? 'meter' : kind === 'commercial' ? 'area' : (kind as SnapshotCostItem['key']),
    ...(meter ? { category: 'Wasser/Abwasser', meterType: 'kaltwasser' as const} : {}),
    ...(kind.startsWith('rest-') ? { meterRest: { referenceMeterId: null, behindMeterIds: null, key: kind.slice(5) as 'area' | 'meter' | 'persons', unitIds: null, subMeters: [] } } : {}),
    ...(kind === 'custom' ? { customShares: Object.fromEntries(units.map((u, i) => [u.id, part(i, 100)])) } : {}),
    ...(kind === 'devices' ? { deviceKind: 'smokeAlarm' as const } : {}),
    ...(kind === 'amounts' ? { notAgreedTenancyIds: [], tenancyAmounts: Object.fromEntries(tenancies.map((t) => [t.id, part(units.findIndex((u) => u.id === t.unitId), amount)])),
      selfAmounts: Object.fromEntries(units.flatMap((u, i) => (u.selfUsed ? [[u.id, part(i, amount)]] : []))) } : {}),
    ...(kind === 'commercial' ? { commercialShare: { mode: 'percent' as const, basisPoints: some([2500, 4000]) } } : {}),
  }
  const reading = (meterId: string, value: number) => [{ id: `${meterId}0`, meterId, date: '2024-12-31', value: 0 }, { id: `${meterId}1`, meterId, date: '2025-12-31', value }]
  const all = own.reduce((x, y) => x + y, 0)
  return {
    kind, models, away: away.filter((x) => x !== 'nie'), owned, amount,
    ...(owned === 'Kauf' ? { ownership: { from: start } } : owned === 'Verkauf' ? { ownership: { transferMonth: start.slice(0, 7) } } : {}),
    length: owned === 'ganz' ? DAYS : owned === 'Kauf' ? (Date.parse('2026-01-01') - Date.parse(start)) / 864e5 : (Date.parse(start) - Date.parse('2025-01-01')) / 864e5,
    equipment: units.map((u) => ({ id: `rwm-${u.id}`, unitId: u.id, kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', quantity: int(1, 4), installedOn: '2015-01-01', removedOn: null, ownership: 'owned' as const, responsible: null })),
    source: {
      units, tenancies, costItems: [item],
      meters: meter ? [...units.map((u) => ({ id: `z-${u.id}`, unitId: u.id, type: 'kaltwasser' as const, name: u.id })), ...(kind === 'meter' ? [] : [{ id: 'haupt', unitId: null, type: 'kaltwasser' as const, name: 'Haupt' }])] : [],
      readings: meter ? [...units.flatMap((u, i) => reading(`z-${u.id}`, own[i] ?? 0)), ...(kind === 'meter' ? [] : reading('haupt', all + int(5, 120)))] : [],
      payments: [], closedSettlements: [],
    },
  }
}

const sharesOf = (c: Case): Shares => taxSharesOf(c.source, YEAR, 'p', { equipment: c.equipment, ...(c.ownership ? { ownership: c.ownership } : {}) })
const label = (seed: number, c: Case): string => `Startwert ${seed}, ${c.kind}, ${c.models.join('/')}, außerhalb ${c.away.join('/') || 'nie'}, ${c.owned}`

test('Anteile aller Wohnungen und privater Teil ergeben zusammen die Kosten, ohne Begrenzung', () => {
  const seen = new Map<string, number>()
  const failures: string[] = []
  for (let seed = 1; seed <= 1500; seed++) {
    const c = draw(seed)
    const { cuts, deductible } = sharesOf(c)
    const sum = [...cuts.values()].reduce((a, x) => a + x, 0)
    // Je Wohnung auf Cent gerundet, die Abrechnung ebenso; über einen Teil des Jahres wiegt ihr Rundungscent mehr.
    if (Math.abs(sum - deductible) > 2 + cuts.size * (1 + DAYS / c.length)) failures.push(`${label(seed, c)}: Summe ${sum}, abziehbar ${deductible} von ${c.amount} (${[...cuts.values()]})`)
    for (const key of [c.kind, c.owned, ...c.models, ...c.away]) seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  assert.deepEqual(failures.slice(0, 8), [], `${failures.length} Abweichungen`)
  for (const key of [...KEYS, ...MODELS, ...AWAY.slice(1), ...OWNED]) assert.ok((seen.get(key) ?? 0) >= 60, `${key} kommt zu selten vor: ${seen.get(key)}`)
})

test('Ein einziger Tag außerhalb ändert Anteile und privaten Teil nur in der Größe eines Tages', () => {
  const failures: string[] = []
  let compared = 0
  for (let seed = 1; seed <= 900; seed++) {
    const c = draw(seed)
    // Einzelbeträge folgen keiner Menge: Wessen Mietverhältnis außerhalb endet, sagt der Vermieter mit dem Betrag.
    if (c.kind === 'amounts') continue
    const still = c.source.units.findIndex((u) => (u.usageChanges ?? []).length === 0 && !u.selfUsed)
    if (still < 0) continue
    const day = 5 + ((seed * 37) % 350)
    const units = c.source.units.map((u, i): SnapshotUnit => (i === still ? { ...u, usageChanges: [{ from: at(day), usage: 'ausgenommen' }, { from: at(day + 1), usage: 'vermietet' }] } : u))
    const [before, after] = [sharesOf(c), sharesOf({ ...c, source: { ...c.source, units } })]
    compared++
    // Ein Tag der ganzen Position, dreifach: Beim Schlüssel nach Personen oder Verbrauch wiegt der eine Tag je Wohnung verschieden viel.
    const limit = 3 + (3 * c.amount) / c.length
    const moved = [...before.cuts].map(([id, x]) => Math.abs((after.cuts.get(id) ?? 0) - x))
    if (Math.max(...moved, Math.abs(after.privateCents - before.privateCents)) > limit) failures.push(`${label(seed, c)}, ${c.source.units[still]?.id} am ${at(day)}: ${[...before.cuts.values()]} / ${before.privateCents} → ${[...after.cuts.values()]} / ${after.privateCents}, höchstens ${limit.toFixed(0)}`)
  }
  assert.deepEqual(failures.slice(0, 8), [], `${failures.length} Abweichungen von ${compared}`)
  assert.ok(compared > 300)
})

test('Die Teile der Wohnungen beim Vermieter ergeben genau, was die Abrechnung dort außer dem Eigenanteil führt', () => {
  let checked = 0
  for (let seed = 1; seed <= 2500; seed++) {
    const c = draw(seed)
    if (!['meter', 'rest-area', 'rest-meter'].includes(c.kind)) continue
    const snapshot = { ...snapshotOf(c.source, YEAR), equipment: c.equipment }
    const settlement = computeSettlement(snapshot)
    const [item] = snapshot.costItems
    if (!item) assert.fail('keine Position')
    const year = { from: '2025-01-01', to: '2025-12-31' }
    const aside = [...distribute(settledInputOf(snapshot, item, settlement, year, year, keyUsageOf(snapshot, item, year))).held.values()].reduce((a, x) => a + x.aside, 0) * item.amountCents
    const pot = settlement.landlord.rows.flatMap((r) => r.landlordParts ?? []).filter((p) => p.reason !== 'selfUse').reduce((a, p) => a + p.cents, 0)
    // Gehört zeitweise keine Wohnung zur Abrechnung, steht der verteilte Rest des Hauptzählers dort ohne Wohnung. In der Steuer tragen ihn alle, der Topf
    // ist dann nur die Obergrenze; dass nichts fehlt, prüfen der erste Test und invariant-steuer-vergabe.test.ts.
    // Eine Wohnung außerhalb trägt auch neben den übrigen ihren Teil am Rest (#163), den die Abrechnung den Mietern gibt; auch das prüfen sie.
    if (c.kind !== 'meter' && c.source.units.some((u) => (u.usageChanges ?? []).length > 0)) continue
    const idle = c.kind.startsWith('rest-') && c.source.units.every((u) => (u.usageChanges ?? []).length > 0)
    assert.ok(idle ? aside < pot + 2 : Math.abs(aside - pot) < 2, `${label(seed, c)}: Teile ${aside}, Topf ${pot}`)
    if (pot > 0) checked++
  }
  assert.ok(checked > 200, `nur ${checked}`)
})
